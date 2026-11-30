import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BOOT_STATES as S,
  canFinishBoot,
  createBootStateMachine,
} from '../../src/renderer/scripts/boot/boot-state-machine.js';
import {
  buildCacheKey,
  createShaderPreparation,
  PREP_STATE,
} from '../../src/renderer/scripts/boot/shader-preparation.js';

const makeClock = () => {
  let time = 0;
  return { now: () => time, advance: (ms) => { time += ms; } };
};

describe('boot state machine', () => {
  it('walks the cold boot path before the game library is reachable', () => {
    const machine = createBootStateMachine({ minDwellMs: {} });
    assert.equal(machine.state(), S.OFF);
    assert.equal(machine.can('ENTER'), false);
    machine.send('BOOT');
    assert.equal(machine.state(), S.BOOT_INTRO);
    assert.equal(machine.send('ENTER'), false);
    machine.send('INTRO_DONE');
    assert.equal(machine.state(), S.SYSTEM_INITIALIZING);
    machine.send('INIT_DONE');
    assert.equal(machine.state(), S.SHADER_PREPARATION);
    machine.send('PREP_DONE');
    assert.equal(machine.state(), S.USER_SESSION_READY);
    machine.send('ENTER');
    assert.equal(machine.state(), S.GAME_LIBRARY);
  });

  it('uses the short wake path from RESTING without repeating the first intro', () => {
    const machine = createBootStateMachine({ initialState: S.RESTING, minDwellMs: {} });
    machine.send('WAKE');
    assert.equal(machine.state(), S.WAKE_INTRO);
    assert.equal(machine.can('BOOT'), false);
    machine.send('INTRO_DONE');
    assert.equal(machine.state(), S.SHADER_PREPARATION);
    machine.send('PREP_DONE');
    assert.equal(machine.state(), S.USER_SESSION_READY);
  });

  it('opens the control center first on PS during a game, never the library', () => {
    const machine = createBootStateMachine({ initialState: S.IN_GAME, minDwellMs: {} });
    machine.send('PS_SHORT');
    assert.equal(machine.state(), S.CONTROL_CENTER_OPENING);
    assert.equal(machine.can('ENTER'), false);
    machine.send('OPENED');
    assert.equal(machine.state(), S.CONTROL_CENTER_OVERLAY);
    machine.send('PS_SHORT');
    assert.equal(machine.state(), S.GAME_RESUME);
    machine.send('RESUMED');
    assert.equal(machine.state(), S.IN_GAME);
  });

  it('keeps a long PS press in the game state instead of opening the overlay', () => {
    const machine = createBootStateMachine({ initialState: S.IN_GAME, minDwellMs: {} });
    assert.equal(machine.send('PS_LONG'), false);
    assert.equal(machine.state(), S.IN_GAME);
    assert.equal(machine.pending().length, 0);
  });

  it('never accepts HOME directly from the game or the overlay', () => {
    const inGame = createBootStateMachine({ initialState: S.IN_GAME, minDwellMs: {} });
    assert.equal(inGame.can('HOME'), false);
    const overlay = createBootStateMachine({ initialState: S.CONTROL_CENTER_OVERLAY });
    assert.equal(overlay.can('ENTER'), false);
    assert.equal(overlay.can('HOME'), true);
  });

  it('only reaches the library through HOME_TRANSITION after the overlay', () => {
    const machine = createBootStateMachine({ initialState: S.CONTROL_CENTER_OVERLAY });
    assert.equal(machine.send('ENTER'), false);
    machine.send('HOME');
    assert.equal(machine.state(), S.HOME_TRANSITION);
    assert.equal(machine.history().at(-1).event, 'HOME');
    machine.send('ENTER');
    assert.equal(machine.state(), S.GAME_LIBRARY);
  });

  it('buffers control input and releases it once the state accepts it', () => {
    const clock = makeClock();
    const machine = createBootStateMachine({
      now: clock.now,
      minDwellMs: { BOOT_INTRO: 320 },
    });
    machine.send('BOOT');
    assert.equal(machine.send('SKIP'), false);
    assert.deepEqual(machine.pending().map((entry) => entry.event), ['SKIP']);
    clock.advance(400);
    machine.send('SKIP');
    assert.equal(machine.state(), S.USER_SESSION_READY);
    assert.equal(machine.pending().length, 0);
  });

  it('clearPending drops buffered control events before they can leak', () => {
    const clock = makeClock();
    const machine = createBootStateMachine({
      now: clock.now,
      minDwellMs: { BOOT_INTRO: 320 },
    });
    machine.send('BOOT');
    machine.send('SKIP');
    assert.equal(machine.pending().length, 1);
    assert.equal(machine.clearPending(), 1);
    assert.equal(machine.pending().length, 0);
    clock.advance(400);
    machine.send('INTRO_DONE');
    assert.equal(machine.state(), S.SYSTEM_INITIALIZING);
  });

  it('allows the session reveal after a skip lands directly in USER_SESSION_READY', () => {
    const clock = makeClock();
    const machine = createBootStateMachine({
      now: clock.now,
      minDwellMs: { BOOT_INTRO: 0 },
    });
    machine.send('BOOT');
    machine.send('SKIP');
    machine.send('SKIP');
    assert.equal(machine.state(), S.USER_SESSION_READY);
    assert.equal(canFinishBoot(machine.state()), true);
    assert.equal(machine.can('PREP_DONE'), false);
  });

  it('never allows SKIP during critical shader work', () => {
    const machine = createBootStateMachine({
      initialState: S.SHADER_PREPARATION,
      minDwellMs: {},
    });
    machine.setCritical(true);
    assert.equal(machine.can('SKIP'), false);
    machine.send('SKIP');
    assert.equal(machine.state(), S.SHADER_PREPARATION);
    machine.setCritical(false);
    machine.send('SKIP');
    assert.equal(machine.state(), S.USER_SESSION_READY);
  });

  it('does not leak a buffered press into the library', () => {
    const machine = createBootStateMachine({
      initialState: S.BOOT_INTRO,
      minDwellMs: { BOOT_INTRO: 0 },
    });
    machine.send('PS_SHORT');
    machine.send('SKIP');
    assert.equal(machine.state(), S.SHADER_PREPARATION);
    machine.send('PREP_DONE');
    assert.equal(machine.state(), S.USER_SESSION_READY);
    assert.equal(machine.pending().length, 0);
    assert.equal(machine.state(), S.USER_SESSION_READY);
  });
});

const memoryStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
};

describe('shader preparation', () => {
  it('runs tasks by priority and never reports 100% before finishing', async () => {
    const order = [];
    const snapshots = [];
    const preparation = createShaderPreparation({
      storage: memoryStorage(),
      delay: async () => {},
      onProgress: (progress) => snapshots.push(progress),
      tasks: [
        { id: 'low', label: 'Baixa', priority: 0, run: async () => order.push('low') },
        { id: 'high', label: 'Alta', priority: 10, run: async () => order.push('high') },
      ],
    });
    const result = await preparation.start({ version: '1' });
    assert.deepEqual(order, ['high', 'low']);
    assert.equal(result.state, PREP_STATE.DONE);
    assert.equal(result.percent, 100);
    assert.equal(result.completed, 2);
    assert.ok(snapshots.every((snapshot) => snapshot.state !== PREP_STATE.DONE || snapshot.percent === 100));
    assert.ok(snapshots.slice(0, -1).every((snapshot) => snapshot.percent <= 99));
  });

  it('reuses the cache on the second run and invalidates it when the GPU changes', async () => {
    const storage = memoryStorage();
    let runs = 0;
    const makeTasks = () => [
      { id: 'ui-symbols', priority: 2, run: async () => { runs += 1; } },
      { id: 'game-art', priority: 1, run: async () => { runs += 1; } },
    ];
    const first = createShaderPreparation({ storage, delay: async () => {}, tasks: makeTasks() });
    const firstResult = await first.start({ version: '1', gpu: 'gpu-a' });
    assert.equal(firstResult.fromCache, 0);
    assert.equal(runs, 2);

    const second = createShaderPreparation({ storage, delay: async () => {}, tasks: makeTasks() });
    const secondResult = await second.start({ version: '1', gpu: 'gpu-a' });
    assert.equal(secondResult.fromCache, 2);
    assert.equal(runs, 2);

    const changed = createShaderPreparation({ storage, delay: async () => {}, tasks: makeTasks() });
    await changed.start({ version: '1', gpu: 'gpu-b' });
    assert.equal(runs, 4);
  });

  it('uses version, backend, driver and resolution in the key', () => {
    const key = buildCacheKey('cache', {
      version: '2', backend: 'vulkan', gpu: 'rtx', driver: '551', resolution: '1920x1080',
    });
    assert.match(key, /^cache:/);
    assert.match(key, /vulkan/);
    assert.match(key, /1920x1080/);
  });

  it('keeps going with a fallback when a task fails', async () => {
    const preparation = createShaderPreparation({
      delay: async () => {},
      tasks: [
        { id: 'broken', priority: 2, run: async () => { throw new Error('no device'); }, fallback: async () => {} },
        { id: 'ok', priority: 1, run: async () => {} },
      ],
    });
    const result = await preparation.start({});
    assert.equal(result.completed, 2);
    assert.equal(result.state, PREP_STATE.ERROR);
    assert.equal(preparation.errors().length, 1);
    assert.match(preparation.errors()[0].message, /no device/);
  });

  it('honours a configurable threshold before showing real progress', async () => {
    let clock = 0;
    const snapshots = [];
    const preparation = createShaderPreparation({
      now: () => clock,
      delay: async () => {},
      progressDelayMs: 500,
      onProgress: (progress) => snapshots.push(progress),
      tasks: [{ id: 'work', priority: 1, run: async () => { clock = 600; } }],
    });
    await preparation.start({});
    assert.equal(snapshots[0].showProgress, false);
    assert.ok(snapshots.some((snapshot) => snapshot.showProgress));
    assert.equal(preparation.setProgressDelay(50), 50);
  });

  it('holds the settling window so fast tasks are not cut short', async () => {
    const preparation = createShaderPreparation({
      delay: async () => {},
      minDurationMs: 80,
      tasks: [{ id: 'fast', priority: 1, run: async () => {} }],
    });
    assert.equal(preparation.setMinDuration(60), 60);
    const started = Date.now();
    const result = await preparation.start({});
    assert.ok(Date.now() - started >= 50, 'preparation should respect the minimum time');
    assert.equal(result.state, PREP_STATE.DONE);
    assert.equal(result.percent, 100);
  });

  it('can be cancelled without waiting for queued work', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let secondRan = false;
    const preparation = createShaderPreparation({
      delay: async () => {},
      tasks: [
        { id: 'wait', priority: 2, run: () => gate },
        { id: 'later', priority: 1, run: async () => { secondRan = true; } },
      ],
    });
    const pending = preparation.start({});
    preparation.cancel();
    release();
    const result = await pending;
    assert.equal(result.state, PREP_STATE.CANCELLED);
    assert.equal(secondRan, false);
  });
});
