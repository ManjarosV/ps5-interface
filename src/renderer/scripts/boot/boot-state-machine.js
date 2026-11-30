/* Finite state machine for the console-like boot/resume flow.
   Pure module: no DOM, no timers of its own, easy to test deterministically. */

export const BOOT_STATES = Object.freeze({
  OFF: 'OFF',
  BOOT_INTRO: 'BOOT_INTRO',
  SYSTEM_INITIALIZING: 'SYSTEM_INITIALIZING',
  SHADER_PREPARATION: 'SHADER_PREPARATION',
  USER_SESSION_READY: 'USER_SESSION_READY',
  GAME_LIBRARY: 'GAME_LIBRARY',
  RESTING: 'RESTING',
  WAKE_INTRO: 'WAKE_INTRO',
  IN_GAME: 'IN_GAME',
  CONTROL_CENTER_OPENING: 'CONTROL_CENTER_OPENING',
  CONTROL_CENTER_OVERLAY: 'CONTROL_CENTER_OVERLAY',
  HOME_TRANSITION: 'HOME_TRANSITION',
  GAME_RESUME: 'GAME_RESUME',
});

/* A skipped boot may already be in USER_SESSION_READY before the orchestrator
   reaches finishBoot(); both states are valid places to reveal the session. */
export const canFinishBoot = (state) =>
  state === BOOT_STATES.SHADER_PREPARATION || state === BOOT_STATES.USER_SESSION_READY;

const S = BOOT_STATES;

const TRANSITIONS = Object.freeze({
  [S.OFF]: { BOOT: S.BOOT_INTRO },
  [S.BOOT_INTRO]: {
    INTRO_DONE: S.SYSTEM_INITIALIZING,
    SKIP: S.SHADER_PREPARATION,
    RESET: S.OFF,
  },
  [S.SYSTEM_INITIALIZING]: {
    INIT_DONE: S.SHADER_PREPARATION,
    SKIP: S.SHADER_PREPARATION,
    RESET: S.OFF,
  },
  [S.SHADER_PREPARATION]: {
    PREP_DONE: S.USER_SESSION_READY,
    SKIP: S.USER_SESSION_READY,
    RESET: S.OFF,
  },
  [S.USER_SESSION_READY]: {
    ENTER: S.GAME_LIBRARY,
    SLEEP: S.RESTING,
    RESET: S.OFF,
  },
  [S.GAME_LIBRARY]: {
    LAUNCH: S.IN_GAME,
    SLEEP: S.RESTING,
    RESET: S.OFF,
  },
  [S.RESTING]: { WAKE: S.WAKE_INTRO, RESET: S.OFF },
  [S.WAKE_INTRO]: {
    INTRO_DONE: S.SHADER_PREPARATION,
    SKIP: S.SHADER_PREPARATION,
    RESET: S.OFF,
  },
  [S.IN_GAME]: {
    PS_SHORT: S.CONTROL_CENTER_OPENING,
    PS_LONG: S.IN_GAME,
    GAME_EXIT: S.GAME_LIBRARY,
    SLEEP: S.RESTING,
    RESET: S.OFF,
  },
  [S.CONTROL_CENTER_OPENING]: {
    OPENED: S.CONTROL_CENTER_OVERLAY,
    PS_SHORT: S.GAME_RESUME,
    CANCEL: S.GAME_RESUME,
    GAME_EXIT: S.GAME_LIBRARY,
    RESET: S.OFF,
  },
  [S.CONTROL_CENTER_OVERLAY]: {
    PS_SHORT: S.GAME_RESUME,
    RESUME: S.GAME_RESUME,
    HOME: S.HOME_TRANSITION,
    SETTINGS: S.USER_SESSION_READY,
    GAME_EXIT: S.GAME_LIBRARY,
    RESET: S.OFF,
  },
  [S.HOME_TRANSITION]: {
    ENTER: S.GAME_LIBRARY,
    GAME_EXIT: S.GAME_LIBRARY,
    RESET: S.OFF,
  },
  [S.GAME_RESUME]: {
    RESUMED: S.IN_GAME,
    PS_SHORT: S.CONTROL_CENTER_OPENING,
    GAME_EXIT: S.GAME_LIBRARY,
    SLEEP: S.RESTING,
    RESET: S.OFF,
  },
});

/* Events kept for the next valid state instead of being dropped while boot or
   shader preparation is still running. Never queue more than a few presses. */
const CONTROL_EVENTS = new Set([
  'PS_SHORT',
  'PS_LONG',
  'SKIP',
  'HOME',
  'RESUME',
  'CANCEL',
]);
const MAX_PENDING = 4;
const PENDING_TTL_MS = 1200;
const DEFAULT_MIN_DWELL_MS = {
  [S.BOOT_INTRO]: 320,
  [S.SYSTEM_INITIALIZING]: 120,
  [S.WAKE_INTRO]: 160,
};

export const createBootStateMachine = ({
  initialState = S.OFF,
  now = () => Date.now(),
  minDwellMs = {},
  onTransition = () => {},
  onEvent = () => {},
} = {}) => {
  let current = TRANSITIONS[initialState] ? initialState : S.OFF;
  let enteredAt = now();
  let critical = false;
  const history = [{ from: null, to: current, event: 'INIT', at: enteredAt }];
  const pending = [];
  const dwell = { ...DEFAULT_MIN_DWELL_MS, ...minDwellMs };

  const dwellReady = () => now() - enteredAt >= (dwell[current] ?? 0);
  const skipAllowed = () => dwellReady() && !critical;

  const move = (event, next, payload) => {
    const from = current;
    current = next;
    enteredAt = now();
    const transition = { from, to: next, event, at: enteredAt, payload };
    history.push(transition);
    onTransition(transition);
    onEvent({ type: 'transition', ...transition });
    return true;
  };

  const can = (event) => {
    const next = TRANSITIONS[current]?.[event];
    if (!next) return false;
    if (event === 'SKIP' && !skipAllowed()) return false;
    return true;
  };

  const dropExpired = () => {
    const timestamp = now();
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      if (timestamp - pending[index].at > PENDING_TTL_MS) pending.splice(index, 1);
    }
  };

  const flushPending = () => {
    dropExpired();
    if (!pending.length) return;
    const index = pending.findIndex((entry) => can(entry.event));
    if (index < 0) return;
    const [entry] = pending.splice(index, 1);
    send(entry.event, entry.payload);
  };

  const send = (event, payload) => {
    if (!can(event)) {
      dropExpired();
      const queued = pending.some((entry) => entry.event === event);
      if (CONTROL_EVENTS.has(event) && !queued && pending.length < MAX_PENDING) {
        pending.push({ event, payload, at: now() });
        onEvent({ type: 'queued', event, from: current, at: now() });
      }
      return false;
    }
    const next = TRANSITIONS[current][event];
    if (next === current && event === 'PS_LONG') {
      onEvent({ type: 'ignored', event, from: current, at: now(), payload });
      return false;
    }
    const accepted = move(event, next, payload);
    /* A press buffered during boot must never leak into a later game session. */
    if (next === S.GAME_LIBRARY || next === S.USER_SESSION_READY) pending.length = 0;
    else flushPending();
    return accepted;
  };

  return {
    state: () => current,
    enteredAt: () => enteredAt,
    elapsed: () => now() - enteredAt,
    history: () => [...history],
    pending: () => pending.map((entry) => ({ ...entry })),
    clearPending: () => {
      const cleared = pending.length;
      pending.length = 0;
      return cleared;
    },
    can,
    send,
    setCritical: (value) => {
      critical = Boolean(value);
      return critical;
    },
    isCritical: () => critical,
    reset: (state = S.OFF) => {
      current = TRANSITIONS[state] ? state : S.OFF;
      enteredAt = now();
      critical = false;
      pending.length = 0;
      history.push({ from: null, to: current, event: 'RESET', at: enteredAt });
      return current;
    },
  };
};
