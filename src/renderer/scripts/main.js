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
import { initClickFx, triggerClickFx } from './ui/click-fx.js';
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

const GUIDE_ROUTE_COOLDOWN_MS = 280;
let lastGuideRouteAt = Number.NEGATIVE_INFINITY;

const routeButton = (button, isRepeat) => {
  if (button === 'guide' && !isRepeat) {
    const now = performance.now();
    if (now - lastGuideRouteAt < GUIDE_ROUTE_COOLDOWN_MS) return;
    lastGuideRouteAt = now;
  }
  triggerClickFx();
  if (button === 'guideLong') {
    bootOrchestrator.handlePsLong();
    return;
  }
  if (bootOrchestrator.handleButton(button, isRepeat)) return;
  handleButton(button, isRepeat);
};

const startApp = async () => {
  /* A sessão anterior pode ter sido encerrada no meio da transição; nunca
     herde o véu preto de desligamento numa inicialização nova. */
  document.body.classList.remove('shutting-down');
  document.getElementById('console-shutdown')?.classList.remove('show');
  document.body.classList.add('ready');
  installImageListeners();
  registerShellCommands();
  initParticles();
  initClickFx();

  const data = await invokeMain('app:init');
  storeInitialData(data);
  /* Warm the GPU/text/font pipeline before the first view, card or wallpaper is
     constructed. The boot intro covers this work; no progress panel is shown. */
  bootOrchestrator.prepareGraphics();
  subscribeToState((state) => {
    if (state.isGameRunning || state.config?.sounds === false) stopAmbient();
    else if (!state.isBooting && !state.isWelcomeVisible) void startAmbient();
  });
  if (data.debug) exposeDebugHooks();

  /* Only the visible home row is built on the boot path. Secondary views,
     sample decoding and cover generation are scheduled after the intro so the
     animation stays on the compositor instead of competing with DOM/audio work. */
  performance.mark?.('ps5es:views-start');
  applyAppearance();
  initHomeView();
  initLibraryView();
  setView('home', true);

  initTopbar();
  applyProfile();
  initFocusRing();
  bindTopbar({ onDismissWelcome: dismissWelcome });
  bindMainEvents(routeButton);
  bindMouseInput();
  bindKeyboardInput(routeButton);
  if (!getState().xinput.available) startGamepadFallback(routeButton);
  startTopbarTimers();
  runCommand('refreshHome');
  runCommand('refreshLibrary');

  void runBootSequence()
    .catch((error) => console.error('Boot', error))
    .finally(() => {
      initMediaView();
      initTrophiesView();
      initSettingsView();
      initPadTest();
      initFileBrowser();
      void initCollectionsView().catch((error) => console.error('Coleções', error));
      void preloadSounds();
      void ensurePcCovers().catch((error) => console.error('Capas de PC', error));
    });
};

startApp().catch((error) => {
  document.body.innerHTML = `<pre style="color:#f88;padding:40px;white-space:pre-wrap">Erro ao iniciar: ${escapeHtml(error.stack || error.message)}</pre>`;
});
