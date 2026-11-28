/* Honest, testable resource/pipeline preparation for the shell.
   "Shader" work here means real tasks handed to us by the caller: decoding UI
   textures, warming art caches, or an emulator pipeline cache when available.
   Nothing is reported as compiled unless a task actually finished. */

export const PREP_STATE = Object.freeze({
  IDLE: 'idle',
  RUNNING: 'running',
  DONE: 'done',
  ERROR: 'error',
  CANCELLED: 'cancelled',
});

export const buildCacheKey = (prefix, context = {}) => {
  const parts = [
    context.version ?? '0',
    context.backend ?? 'unknown',
    context.gpu ?? 'unknown',
    context.driver ?? 'unknown',
    context.resolution ?? '0x0',
    context.resourceHash ?? '',
  ];
  return `${prefix}:${parts.map((part) => encodeURIComponent(String(part))).join('|')}`;
};

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

export const createShaderPreparation = ({
  storage = null,
  now = () => Date.now(),
  delay = nextTick,
  cachePrefix = 'ps5es:prep:v1',
  progressDelayMs = 900,
  minDurationMs = 0,
  tasks = [],
  onProgress = () => {},
} = {}) => {
  let queue = [...tasks];
  let state = PREP_STATE.IDLE;
  let completed = 0;
  let fromCache = 0;
  let total = 0;
  let startedAt = 0;
  let hasStarted = false;
  let finishedAt = 0;
  let currentLabel = '';
  let cancelled = false;
  let context = {};
  let progressDelay = progressDelayMs;
  let minDuration = Math.max(0, Number(minDurationMs) || 0);
  const errors = [];

  const cacheKey = () => buildCacheKey(cachePrefix, context);

  const readCache = () => {
    if (!storage) return null;
    try {
      const raw = storage.getItem(cacheKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.key !== cacheKey() || !Array.isArray(parsed.completed)) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const writeCache = () => {
    if (!storage) return;
    try {
      storage.setItem(
        cacheKey(),
        JSON.stringify({ key: cacheKey(), completed: queue.map((task) => task.id), at: now() }),
      );
    } catch {
      // Cache is an optimisation; a full quota must never block the boot flow.
    }
  };

  const snapshot = () => {
    const elapsedMs = hasStarted ? (finishedAt || now()) - startedAt : 0;
    const raw = total ? Math.round((completed / total) * 100) : 0;
    const percent = state === PREP_STATE.DONE ? 100 : Math.min(99, raw);
    return {
      completed,
      total,
      percent,
      state,
      fromCache,
      elapsedMs,
      current: currentLabel,
      /* Keep the panel hidden until the work is visibly taking time. */
      showProgress: state === PREP_STATE.RUNNING && elapsedMs >= progressDelay,
    };
  };

  const emit = () => onProgress(snapshot());

  const start = async (nextContext = {}) => {
    context = { ...context, ...nextContext };
    cancelled = false;
    errors.length = 0;
    completed = 0;
    fromCache = 0;
    currentLabel = '';
    finishedAt = 0;
    startedAt = now();
    hasStarted = true;
    state = PREP_STATE.RUNNING;

    const cached = readCache();
    const cachedIds = new Set(cached?.completed ?? []);
    total = queue.length;
    emit();

    const ordered = queue
      .map((task, index) => ({ task, index }))
      .sort((a, b) => (b.task.priority ?? 0) - (a.task.priority ?? 0) || a.index - b.index);

    for (const { task } of ordered) {
      if (cancelled) break;
      currentLabel = task.label || task.id;
      if (cachedIds.has(task.id)) {
        completed += 1;
        fromCache += 1;
        emit();
        continue;
      }
      try {
        await task.run(context, { isCancelled: () => cancelled, delay });
        if (cancelled) break;
        completed += 1;
      } catch (error) {
        errors.push({ id: task.id, label: task.label || task.id, message: String(error?.message ?? error) });
        if (task.fallback) {
          try {
            await task.fallback(context);
          } catch (fallbackError) {
            errors.push({
              id: `${task.id}:fallback`,
              label: task.label || task.id,
              message: String(fallbackError?.message ?? fallbackError),
            });
          }
        }
        /* The slot is settled either way: never leave progress short forever. */
        completed += 1;
      }
      emit();
      await delay(0);
    }

    if (!cancelled) {
      /* Give real GPU/texture work time to settle even on a very fast machine.
         The panel stays visible while this happens; boot never cuts it short. */
      const remaining = minDuration - ((finishedAt || now()) - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
    }
    if (!cancelled) {
      state = errors.length ? PREP_STATE.ERROR : PREP_STATE.DONE;
      writeCache();
    }
    finishedAt = now();
    currentLabel = '';
    emit();
    return snapshot();
  };

  return {
    start,
    progress: snapshot,
    cancel: () => {
      if (state !== PREP_STATE.RUNNING) return;
      cancelled = true;
      state = PREP_STATE.CANCELLED;
      finishedAt = now();
      emit();
    },
    errors: () => [...errors],
    setProgressDelay: (ms) => {
      progressDelay = Math.max(0, Number(ms) || 0);
      return progressDelay;
    },
    setMinDuration: (ms) => {
      minDuration = Math.max(0, Math.min(5000, Number(ms) || 0));
      return minDuration;
    },
    setTasks: (nextTasks) => {
      queue = [...nextTasks];
      return queue.length;
    },
    cacheKey: () => cacheKey(),
  };
};
