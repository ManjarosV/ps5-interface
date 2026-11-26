import { bootOrchestrator } from './boot/boot-orchestrator.js';
import { invokeMain } from './core/api.js';
import { registerCommands, runCommand } from './core/commands.js';
import { escapeHtml } from './core/dom.js';
import { buildGamesById } from './core/selectors.js';
import { getState, subscribeToState, updateState } from './core/store.js';
import { handleButton } from './input/button-router.js';
import { startGamepadFallback } from './input/gamepad-fallback.js';
import { bindKeyboardInput } from './input/keyboard-input.js';
import { bindMainEvents } from './input/main-events.js';
import { bindMouseInput } from './input/mouse-input.js';
import { initFocusRing } from './ui/focus-ring.js';
import { installImageListeners } from './ui/images.js';
import { initParticles } from './ui/particles.js';
import { preloadSounds, startAmbient, stopAmbient } from './ui/sound.js';
import { initCollectionsView } from './views/collections/collections-view.js';
import { initPadTest } from './views/controllers/pad-test.js';
import { initFileBrowser } from './views/file-browser/file-browser.js';
import { openGameInfo } from './views/game/game-info.js';
import { openGameOptions, toggleFavorite } from './views/game/game-options.js';
import { launchGame } from './views/game/game-session.js';
import { initHomeView } from './views/home/home-view.js';
import { initLibraryView } from './views/library/library-view.js';
import { initMediaView } from './views/media/media-view.js';
import { createPcCover } from './views/pc-games/pc-cover.js';
import { initSettingsView } from './views/settings/settings-view.js';
import { applyAppearance, applyProfile, setPadType } from './views/shell/appearance.js';
import { setBackground } from './views/shell/background.js';
import { dismissWelcome, runBootSequence } from './views/shell/boot.js';
import { openControlCenter } from './views/shell/control-center.js';
import { rescanLibrary, setGames } from './views/shell/library-data.js';
import { openPowerMenu, quitApp } from './views/shell/power-menu.js';
import { setView, updateHints } from './views/shell/view-switcher.js';
import { bindTopbar, initTopbar, startTopbarTimers } from './views/topbar/topbar.js';
import { initTrophiesView } from './views/trophies/trophies-view.js';

const registerShellCommands = () =>
  registerCommands({
    setView,
    updateHints,
    rescanLibrary,
    setGames,
    setBackground,
    applyProfile,
    applyAppearance,
    setPadType,
    quitApp,
    launchGame,
    toggleFavorite,
    openGameOptions,
    openGameInfo,
    openPowerMenu,
    openControlCenter,
    replayFirstRunIntro: () => bootOrchestrator.replayFirstRunIntro(),
  });

const findInitialPadType = (pads) => {
  const firstPad = [...pads.slots, ...pads.unassigned].find(
    (pad) => pad.connected !== false && pad.type,
  );
  return firstPad ? firstPad.type : null;
};

const storeInitialData = (data) => {
  const games = data.library || [];
  updateState({
    config: data.config,
    stats: data.stats || { games: {} },
    xinput: data.xinput,
    pads: data.pads,
    padType: findInitialPadType(data.pads),
    paths: data.paths,
    version: data.version,
    consoleMode: Boolean(data.consoleMode),
    defaultSystems: data.defaultSystems,
    defaultOptimize: data.defaultOptimize,
    games,
    gamesById: buildGamesById(games),
  });
};

const exposeDebugHooks = () => {
  window.shellDebug = { store: { getState }, commands: { run: runCommand } };
};

const ensurePcCovers = async () => {
  await invokeMain('pcgames:ensureArt');
  const missingCovers = getState().games.filter((game) => game.system === 'pc' && !game.cover);
  for (const game of missingCovers) {
    try {
      await createPcCover(game.id);
    } catch {
      // A capa é opcional; o wallpaper já foi garantido no processo principal.
    }
  }
};

const routeButton = (button, isRepeat) => {
  if (button === 'guideLong') {
    bootOrchestrator.handlePsLong();
    return;
  }
  if (bootOrchestrator.handleButton(button, isRepeat)) return;
  handleButton(button, isRepeat);
};

const startApp = async () => {
  document.body.classList.add('ready');
  installImageListeners();
  registerShellCommands();
  initParticles();
  initPadTest();
  initFileBrowser();

  const data = await invokeMain('app:init');
  storeInitialData(data);
  subscribeToState((state) => {
    if (state.isGameRunning || state.config?.sounds === false) stopAmbient();
    else if (!state.isBooting && !state.isWelcomeVisible) void startAmbient();
  });
  if (data.debug) exposeDebugHooks();

  /* Boot art and particles start before slow library/art work. */
  applyAppearance();
  initHomeView();
  initMediaView();
  initLibraryView();
  initTrophiesView();
  initSettingsView();
  void initCollectionsView().catch((error) => console.error('Coleções', error));
  setView('home', true);
  runBootSequence();
  void preloadSounds();

  initTopbar();
  applyProfile();
  initFocusRing();
  bindTopbar({ onDismissWelcome: dismissWelcome });
  bindMainEvents(routeButton);
  void ensurePcCovers().catch((error) => console.error('Capas de PC', error));
  bindMouseInput();
  bindKeyboardInput(routeButton);
  if (!getState().xinput.available) startGamepadFallback(routeButton);
  startTopbarTimers();
  runCommand('refreshHome');
  runCommand('refreshLibrary');
};

startApp().catch((error) => {
  document.body.innerHTML = `<pre style="color:#f88;padding:40px;white-space:pre-wrap">Erro ao iniciar: ${escapeHtml(error.stack || error.message)}</pre>`;
});
