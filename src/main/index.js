import { execFile } from 'node:child_process';
import path from 'node:path';
import { app, powerMonitor } from 'electron';

// GPU fallback crash (error_code=18 / "GPU process isn't usable") on some machines.
// Software rendering keeps the shell stable; override with PS5EMU_ENABLE_GPU=1.
if (process.env.PS5EMU_ENABLE_GPU !== '1') {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
  app.commandLine.appendSwitch('in-process-gpu');
}
import {
  DATA_DIR_NAME,
  DATA_FILES,
  ELECTRON_DATA_DIR,
  GAME_WINDOW_EARLY_POLL_MS,
  GAME_AUDIO_REVEAL_DELAY_MS,
  GAME_LOAD_HOLD_MS,
  GAME_WINDOW_FOCUS_TIMEOUT_MS,
  HIDE_AFTER_LAUNCH_MS,
} from './constants/app.js';
import {
  configureAppPaths,
  ensureDirectory,
  resolveDataPath,
  resolveRootDir,
} from './core/app-paths.js';
import { getConfig, loadConfig } from './core/config-store.js';
import { readJsonFileOrDefault, writeJsonFile } from './core/json-file.js';
import { loadStats } from './core/stats-store.js';
import {
  getGameProcessIds,
  getSessionProcessIds,
  isGameRunning,
  killGame,
} from './emulators/runner.js';
import { startComboWatcher } from './input/combo-watcher.js';
import { createControllerHub } from './input/controller-hub.js';
import { GUIDE_ACTIONS, resolveGuideAction } from './input/guide-press.js';
import { registerAppIpc } from './ipc/register-app-ipc.js';
import { registerControllerIpc } from './ipc/register-controller-ipc.js';
import { registerFileIpc } from './ipc/register-file-ipc.js';
import { registerGameIpc } from './ipc/register-game-ipc.js';
import { registerLibraryIpc } from './ipc/register-library-ipc.js';
import { registerPcGamesIpc } from './ipc/register-pc-games-ipc.js';
import { registerProfileIpc } from './ipc/register-profile-ipc.js';
import { registerRetroAchievementsIpc } from './ipc/register-retroachievements-ipc.js';
import { registerSetupIpc } from './ipc/register-setup-ipc.js';
import { registerSystemIpc } from './ipc/register-system-ipc.js';
import { downloadAllPcWallpapers } from './library/pc-art-network.js';
import { enqueueCoverDownloads } from './library/cover-downloads.js';
import { mapGamesWithArt } from './library/game-art.js';
import { listPcGames } from './library/pc-games.js';
import { recoverOpenSessions } from './library/playtime.js';
import { createShortcutScanner } from './library/pc-shortcuts.js';
import { ensureAllPcGameArt } from './library/pc-wallpaper.js';
import { loadCachedLibrary, scanLibrary } from './library/scanner.js';
import {
  findGameWindow,
  focusGameWindow,
  forceGameFullscreen,
  hideGameWindow,
  hideOtherGameWindows,
  hideWindowsTaskbar,
  isForegroundWindow,
  makeGameFullscreen,
  showGameWindow,
  showWindowsTaskbar,
  sendGameWindowToBack,
} from './system/game-window.js';
import { stopPerfMonitor } from './system/perf-monitor.js';
import { initAutoUpdater } from './system/auto-updater.js';
import { createGameOverlay } from './window/game-overlay.js';
import { makeGameShortcutToggle, unregisterAllShortcuts } from './window/keyboard-shortcuts.js';
import {
  createMainWindow,
  hideMainWindowForGame,
  isWindowAvailable,
  loadRendererPage,
  lowerMainWindowForGame,
  restoreMainWindow,
  restoreMainWindowInstantly,
  sendToWindow,
  showMainWindowOverGame,
} from './window/main-window.js';

let isConsoleMode =
  process.argv.includes('--console-mode') || process.env.EMU_CONSOLE_MODE === '1';

const rootDir = resolveRootDir({ isPackaged: app.isPackaged, execPath: process.execPath });
configureAppPaths({
  rootDir,
  dataDir: process.env.EMU_DATA
    ? path.resolve(process.env.EMU_DATA)
    : path.join(rootDir, DATA_DIR_NAME),
});
app.setPath('userData', ensureDirectory(resolveDataPath(ELECTRON_DATA_DIR)));

const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) app.quit();

let mainWindow = null;
let library = [];
let allowConsoleExit = false;
let pendingGameFocus = null;
let activeGameWindow = null;
let gameAudioReady = false;

const getWindow = () => mainWindow;

const sendToRenderer = (channel, payload) => sendToWindow(mainWindow, channel, payload);

const restoreWindow = () => {
  const isFullscreen = getConfig().fullscreen || isConsoleMode;
  if (isConsoleMode) restoreMainWindowInstantly(mainWindow, isFullscreen);
  else restoreMainWindow(mainWindow, isFullscreen);
};

/* Unlike restoreWindow, this keeps the shell above the game until resume. */
const showOverlayWindow = () => {
  const isFullscreen = getConfig().fullscreen || isConsoleMode;
  showMainWindowOverGame(mainWindow, isFullscreen);
};

const gameIdsForFocus = () => {
  const gameIds = getGameProcessIds();
  return gameIds.length ? gameIds : getSessionProcessIds();
};

const focusActiveGame = () => {
  if (activeGameWindow && isForegroundWindow(activeGameWindow)) return true;
  const found = findGameWindow(gameIdsForFocus());
  if (found) activeGameWindow = found;
  return activeGameWindow ? focusGameWindow(activeGameWindow) : false;
};

const hideWindowForGame = () => {
  if (isConsoleMode) {
    focusActiveGame();
    lowerMainWindowForGame(mainWindow);
  } else hideMainWindowForGame(mainWindow, getConfig().hideOnLaunch);
};

const cancelGameFocusWatch = () => {
  if (!pendingGameFocus) return;
  clearTimeout(pendingGameFocus.timer);
  clearInterval(pendingGameFocus.timer);
  clearTimeout(pendingGameFocus.holdTimer);
  clearTimeout(pendingGameFocus.revealTimer);
  pendingGameFocus.controller?.abort();
  pendingGameFocus = null;
};

const finishGameTransition = (gameWindow) => {
  cancelGameFocusWatch();
  if (!isGameRunning() || !isWindowAvailable(mainWindow)) return;
  activeGameWindow = gameWindow;
  showGameWindow(gameWindow);
  hideOtherGameWindows(getSessionProcessIds(), gameWindow);
  if (!forceGameFullscreen(gameWindow)) makeGameFullscreen(gameWindow);
  mainWindow.setAlwaysOnTop(false);
  hideWindowForGame();
  /* A second nudge catches windows that ignore the first SetForegroundWindow. */
  setTimeout(() => {
    if (isGameRunning() && activeGameWindow) focusGameWindow(activeGameWindow);
  }, 300);
  /* One-time handoff only: after this the user is free to Alt+Tab away. */
};

/* The handoff screen stays over the game until real game audio starts. */
const watchGameFocus = ({ fresh = false, holdMs = GAME_LOAD_HOLD_MS } = {}) => {
  cancelGameFocusWatch();
  if (fresh) gameAudioReady = false;
  /* Resuming an already audible game must not replay the handoff veil. */
  if (!fresh && gameAudioReady && isGameRunning()) {
    const readyWindow = findGameWindow(gameIdsForFocus(), { includeHidden: true });
    if (readyWindow) {
      finishGameTransition(readyWindow);
      return;
    }
  }
  if (!isConsoleMode) {
    pendingGameFocus = { timer: setTimeout(finishGameTransition, HIDE_AFTER_LAUNCH_MS) };
    return;
  }
  if (!isWindowAvailable(mainWindow)) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  if (!mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
  mainWindow.setAlwaysOnTop(true);
  mainWindow.focus();
  hideWindowsTaskbar();

  const controller = new AbortController();
  const startedAt = Date.now();
  const timer = setInterval(() => {
    if (!isGameRunning() || controller.signal.aborted) {
      cancelGameFocusWatch();
      return;
    }
    /* Re-assert the guard: games may promote themselves above the shell. */
    mainWindow.setAlwaysOnTop(true);
    const gameWindow = findGameWindow(gameIdsForFocus(), { includeHidden: true });
    if (gameWindow && gameAudioReady) {
      finishGameTransition(gameWindow);
      return;
    }
    /* Hide it from its first frame: no flash of the game's own loading screen. */
    if (gameWindow) {
      hideGameWindow(gameWindow);
      sendGameWindowToBack(gameWindow);
    }
    /* Never reveal the desktop: keep the handoff screen up until the game takes over. */
    if (Date.now() - startedAt >= GAME_WINDOW_FOCUS_TIMEOUT_MS) {
      cancelGameFocusWatch();
      if (isWindowAvailable(mainWindow)) mainWindow.setAlwaysOnTop(false);
    }
  }, GAME_WINDOW_EARLY_POLL_MS);
  pendingGameFocus = { timer, controller };

  if (gameAudioReady) sendToRenderer('game:handoff-black');

  if (!gameAudioReady) {
    /* Hold through the silent loading stage. `holdMs` is measured from the
       launch click; the black handoff lands just before the game appears. */
    const blackAt = Math.max(0, holdMs - GAME_AUDIO_REVEAL_DELAY_MS);
    const holdTimer = setTimeout(() => {
      if (controller.signal.aborted) return;
      sendToRenderer('game:handoff-black');
    }, blackAt);
    const revealTimer = setTimeout(() => {
      if (controller.signal.aborted || !isGameRunning()) return;
      gameAudioReady = true;
      const gameWindow = findGameWindow(gameIdsForFocus(), { includeHidden: true });
      if (gameWindow) finishGameTransition(gameWindow);
    }, holdMs);
    pendingGameFocus.holdTimer = holdTimer;
    pendingGameFocus.revealTimer = revealTimer;
  }
};

/* PS during the hold reveals the game immediately. */
const revealGameNow = () => {
  if (!pendingGameFocus || !isGameRunning()) return false;
  const gameWindow = findGameWindow(gameIdsForFocus(), { includeHidden: true });
  if (!gameWindow) return false;
  cancelGameFocusWatch();
  sendToRenderer('game:handoff-black');
  finishGameTransition(gameWindow);
  return true;
};

const enableConsoleMode = () => {
  if (isConsoleMode) {
    restoreWindow();
    return;
  }
  isConsoleMode = true;
  allowConsoleExit = false;
  if (isWindowAvailable(mainWindow)) restoreMainWindowInstantly(mainWindow, true);
  sendToRenderer('console:enabled');
};

const controllerHub = createControllerHub({
  loadSettings: () => readJsonFileOrDefault(resolveDataPath(DATA_FILES.controllers), {}),
  saveSettings: (settings) => writeJsonFile(resolveDataPath(DATA_FILES.controllers), settings),
});

const overlay = createGameOverlay({
  showWindow: showOverlayWindow,
  hideWindow: hideWindowForGame,
  onShow: cancelGameFocusWatch,
  onResume: () => {
    if (isGameRunning()) watchGameFocus();
  },
  sendToRenderer,
  isGameRunning,
});

const setGameShortcutsEnabled = makeGameShortcutToggle({
  killGame,
  toggleOverlay: overlay.toggle,
  areShortcutsAllowed: () => getConfig().keyboardShortcuts !== false,
});

const buildCoverCallbacks = () => ({
  onUpdate: (gameId, art) => sendToRenderer('cover', { id: gameId, ...art }),
  onProgress: (progress) => sendToRenderer('covers:progress', progress),
});

const rescanLibrary = async () => {
  library = await scanLibrary();
  sendToRenderer('library', mapGamesWithArt(library));
  if (getConfig().coverDownload) enqueueCoverDownloads(library, buildCoverCallbacks());
  return library;
};

const shortcutScanner = createShortcutScanner({
  readFileIcon: (file, options) => app.getFileIcon(file, options),
  rescanLibrary: () => rescanLibrary(),
  sendToRenderer,
});

/* The renderer already cut to solid black. Keep that black window alive until the
   power-off happens: exiting here uncovered Windows' own "Desligando..." spinner. */
const shutdownPc = () => {
  allowConsoleExit = true;
  const window = getWindow();
  if (isWindowAvailable(window)) {
    window.setAlwaysOnTop(true);
    if (!window.isFullScreen()) window.setFullScreen(true);
    window.focus();
  }
  hideWindowsTaskbar();
  const fallback = () => {
    execFile('shutdown.exe', ['/s', '/t', '0', '/f'], { windowsHide: true }, (error) => {
      if (error) {
        showWindowsTaskbar();
        app.quit();
      }
    });
  };
  /* /p powers off with no timeout or warning, unlike /s /t 0. */
  execFile('shutdown.exe', ['/p', '/f'], { windowsHide: true }, (error) => {
    if (error) fallback();
  });
};

/* Rest mode: same screen treatment, but the PC sleeps instead of powering off. */
const restPc = () => {
  execFile('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], () => {});
};

const ipcContext = {
  controllerHub,
  overlay,
  getWindow,
  getLibrary: () => library,
  rescanLibrary,
  sendToRenderer,
  restoreWindow,
  watchGameFocus,
  cancelGameFocusWatch,
  onGameExit: () => showWindowsTaskbar(),
  get consoleMode() {
    return isConsoleMode;
  },
  allowConsoleExit: () => {
    allowConsoleExit = true;
  },
  restartConsole: () => {
    allowConsoleExit = true;
    app.relaunch({ args: [...process.argv.slice(1), '--console-mode'] });
    app.exit(0);
  },
  shutdownPc,
  restPc,
  setGameShortcutsEnabled,
  buildCoverCallbacks,
  readFileIcon: (file, options) => app.getFileIcon(file, options),
  scanShortcuts: () => shortcutScanner.scan(),
};

const registerIpc = () => {
  registerAppIpc(ipcContext);
  registerProfileIpc(ipcContext);
  registerLibraryIpc(ipcContext);
  registerGameIpc(ipcContext);
  registerSetupIpc(ipcContext);
  registerControllerIpc(ipcContext);
  registerRetroAchievementsIpc(ipcContext);
  registerSystemIpc(ipcContext);
  registerFileIpc(ipcContext);
  registerPcGamesIpc(ipcContext);
};

const isWindowInteractive = () =>
  isWindowAvailable(mainWindow) && mainWindow.isVisible() && !mainWindow.isMinimized();

const startInput = () => {
  /* Short PS opens the control center; a long hold opens the power menu.
     The hold timer uses a monotonic clock and is cancelled on release. */
  const guideHoldMs = Math.max(400, Number(getConfig().psLongPressMs) || 620);
  const guideCooldownMs = 280;
  let lastGuideActionAt = Number.NEGATIVE_INFINITY;
  let guidePress = null;
  const clearGuidePress = () => {
    if (guidePress?.timer) clearTimeout(guidePress.timer);
    guidePress = null;
  };
  const fireGuideLong = (inGame) => {
    if (!guidePress || guidePress.longFired) return;
    guidePress.longFired = true;
    lastGuideActionAt = performance.now();
    if (inGame) {
      if (!overlay.isOpen()) overlay.show({ silent: true });
      sendToRenderer('game:ps-long');
    } else {
      sendToRenderer('input', { button: 'guideLong', repeat: false });
    }
  };

  controllerHub.on('press', (button, isRepeat) => {
    if (button === 'guide' && !isRepeat) {
      clearGuidePress();
      const inGame = isGameRunning();
      const timer = setTimeout(() => fireGuideLong(inGame), guideHoldMs);
      guidePress = { timer, startedAt: performance.now(), longFired: false, inGame };
      return;
    }
    if (isGameRunning() && !overlay.isOpen()) return;
    if (!isWindowInteractive()) return;
    sendToRenderer('input', { button, repeat: isRepeat });
  });
  controllerHub.on('release', (button) => {
    if (button !== 'guide' || !guidePress) return;
    const press = guidePress;
    clearGuidePress();
    if (press.longFired) return;
    /* Ignore accidental double taps before they can desync overlay state. */
    if (performance.now() - lastGuideActionAt < guideCooldownMs) return;
    lastGuideActionAt = performance.now();
    /* During the launch hold, PS skips straight into the game. */
    if (revealGameNow()) return;
    const action = resolveGuideAction({
      heldMs: performance.now() - press.startedAt,
      holdMs: guideHoldMs,
      inGame: press.inGame,
      overlayOpen: overlay.isOpen(),
    });
    if (action === GUIDE_ACTIONS.POWER) {
      if (press.inGame && !overlay.isOpen()) overlay.show({ silent: true });
      sendToRenderer(press.inGame ? 'game:ps-long' : 'input', {
        button: 'guideLong',
        repeat: false,
      });
    } else if (action === GUIDE_ACTIONS.RESUME) {
      overlay.resume();
    } else if (action === GUIDE_ACTIONS.OPEN && press.inGame) {
      overlay.show();
    } else if (action === GUIDE_ACTIONS.OPEN && isWindowInteractive()) {
      sendToRenderer('input', { button: 'guide', repeat: false });
    }
  });
  controllerHub.on('connect', (summary) => sendToRenderer('pad', { ...summary, connected: true }));
  controllerHub.on('disconnect', (summary) =>
    sendToRenderer('pad', { ...summary, connected: false }),
  );
  controllerHub.on('change', () => sendToRenderer('pads:changed', controllerHub.listControllers()));
  controllerHub.on('active', (controllerType) => sendToRenderer('pads:active', controllerType));
  controllerHub.on('state', (state) => sendToRenderer('pads:state', state));
  startComboWatcher({
    listHeldButtonSets: controllerHub.listHeldButtonSets,
    readComboConfig: (comboKey) => getConfig()[comboKey],
    isGameRunning,
    actions: { killCombo: killGame, homeCombo: overlay.toggle },
  });
  controllerHub.start();
};

const buildDevSnapshotContext = () => {
  let simulatedDevices = [];
  return {
    pads: {
      get fake() {
        return simulatedDevices;
      },
      set fake(devices) {
        simulatedDevices = devices;
        controllerHub.setSimulatedDevices(devices);
      },
    },
  };
};

const openMainWindow = async () => {
  mainWindow = createMainWindow({
    isFullscreen: getConfig().fullscreen || isConsoleMode,
    onHidden: stopPerfMonitor,
  });
  mainWindow.on('close', (event) => {
    if (!isConsoleMode || allowConsoleExit) return;
    event.preventDefault();
    sendToRenderer('console:closeBlocked');
  });
  if (process.env.EMU_SNAPSHOT) {
    const { startDevSnapshot } = await import('./dev/devsnap.js');
    startDevSnapshot(mainWindow, app, buildDevSnapshotContext());
  }
  loadRendererPage(mainWindow);
};

app.on('second-instance', (_event, argv) => {
  if (argv.includes('--console-mode')) enableConsoleMode();
  /* Mesmo quando o modo console já estava ativo, traga a janela já existente
     para frente: um duplo clique no atalho deve parecer inicialização imediata. */
  restoreWindow();
});

app.whenReady().then(async () => {
  powerMonitor.on('resume', () => sendToRenderer('rest:ended'));
  loadConfig();
  loadStats();
  recoverOpenSessions();
  library = loadCachedLibrary();
  registerIpc();
  startInput();
  await openMainWindow();
  initAutoUpdater({ sendToRenderer });
  rescanLibrary().catch((error) => console.error('Library rescan failed', error));
  shortcutScanner.start();
  /* Icon extraction/wallpaper probing is background work: keep the window,
     rescan and shortcut scanner off its critical path and let the event loop
     breathe between games so boot stays responsive. */
  void ensureAllPcGameArt(ipcContext.readFileIcon)
    .then((changed) => (changed ? rescanLibrary() : undefined))
    .then(() => downloadAllPcWallpapers(listPcGames()))
    .then((changed) => {
      if (changed) rescanLibrary().catch((error) => console.error('Library rescan failed', error));
    })
    .catch((error) => console.error('Falha ao preparar arte/wallpapers dos jogos de PC', error));
});

app.on('will-quit', () => {
  unregisterAllShortcuts();
  stopPerfMonitor();
});

app.on('window-all-closed', () => {
  controllerHub.stop();
  app.quit();
});
