import { CONSOLE_TRANSITION_REVEAL_MS } from '../../constants/ui.js';
import { invokeMain } from '../../core/api.js';
import { runCommand } from '../../core/commands.js';
import { delay, escapeHtml, queryOne } from '../../core/dom.js';
import { formatDuration } from '../../core/format.js';
import { storeGameStats } from '../../core/persistence.js';
import {
  findEmulatorForGame,
  findGame,
  formatComboId,
  isParticlesEnabled,
  resolveParticleLevel,
} from '../../core/selectors.js';
import { getState, updateState } from '../../core/store.js';
import {
  fadeInConsoleTransition,
  hideConsoleTransition,
  resetConsoleTransition,
  showConsoleTransition,
} from '../../ui/console-transition.js';
import { renderGlyph } from '../../ui/glyphs.js';
import {
  endLaunchScreen,
  setLaunchSubtitle,
  showLaunchCover,
  startLaunchAnimation,
} from '../../ui/launch-screen.js';
import { closeModal, getTopModal } from '../../ui/modal.js';
import { disperseParticles, startParticles, stopParticles } from '../../ui/particles.js';
import { playSound, stopAmbient } from '../../ui/sound.js';
import { showToast } from '../../ui/toast.js';
import { focusElement, getNavScope } from '../../navigation/spatial-navigation.js';
import { openQuickMenu } from './quick-menu.js';

const LAUNCH_ERROR_DELAY_MS = 600;
const LAUNCH_ROW_CLOSE_MS = 1850;
const STOP_PARTICLES_AFTER_LAUNCH_MS = 1900;
const STOP_PARTICLES_AFTER_RESUME_MS = 800;
const CRASH_WINDOW_MS = 5000;
const LONG_SESSION_MS = 60000;
const OVERLAY_EXTERNAL_CLOSE = '__external';

let pendingLaunchTransition = null;

const stopParticlesWhileRunning = (delayMs) =>
  setTimeout(() => {
    if (getState().isGameRunning) stopParticles();
  }, delayMs);

const restoreParticles = () => {
  const { config } = getState();
  if (isParticlesEnabled(config)) startParticles(resolveParticleLevel(config));
};

const beginLaunchExit = () => {
  document.body.classList.remove('home-enter');
  document.body.classList.add('home-launch');
};

const endLaunchExit = () => document.body.classList.remove('home-launch');

const findRunningGame = () => {
  const state = getState();
  return findGame(state, state.runningGameId);
};

export const launchGame = async (game, fromElement) => {
  const state = getState();
  if (state.isGameRunning || state.isLaunching || !game) return;
  updateState({ isLaunching: true });
  const fromRect = fromElement ? fromElement.getBoundingClientRect() : null;
  const usesConsoleTransition = Boolean(state.consoleMode);
  playSound('launch');
  /* Kill the looping ambience now: the audio watch must not hear the shell. */
  if (usesConsoleTransition) stopAmbient(0.05);
  /* The row and particles play first; the black handoff lands after them. */
  pendingLaunchTransition = usesConsoleTransition
    ? setTimeout(() => {
        pendingLaunchTransition = null;
        fadeInConsoleTransition();
      }, LAUNCH_ROW_CLOSE_MS)
    : null;
  const transitionTimer = pendingLaunchTransition;
  if (!usesConsoleTransition) startLaunchAnimation(game, fromRect);
  beginLaunchExit();
  disperseParticles();
  const result = await invokeMain('game:launch', game.id);
  if (!result.ok) {
    if (transitionTimer) clearTimeout(transitionTimer);
    pendingLaunchTransition = null;
    await delay(LAUNCH_ERROR_DELAY_MS);
    if (usesConsoleTransition) resetConsoleTransition();
    else endLaunchScreen();
    endLaunchExit();
    restoreParticles();
    updateState({ isLaunching: false });
    showToast('Não foi possível iniciar o jogo', result.error, {
      kind: 'launchError',
      ms: 6500,
      image: game.cover,
    });
    return;
  }
  storeGameStats(game.id, result.stats);
  updateState({ isGameRunning: true, runningGameId: game.id, isLaunching: false });
  const comboId = formatComboId(getState().config.killCombo);
  setLaunchSubtitle(
    `${escapeHtml(result.emulatorName)} · segure ${renderGlyph(comboId)} para fechar o jogo`,
  );
  stopParticlesWhileRunning(STOP_PARTICLES_AFTER_LAUNCH_MS);
};

export const showResumeCover = () => {
  if (getState().consoleMode) {
    showConsoleTransition();
  } else {
    const game = findRunningGame();
    const comboId = formatComboId(getState().config.homeCombo);
    showLaunchCover(
      game ? game.title : '',
      `Retomando o jogo · segure ${renderGlyph(comboId)} para voltar ao launcher`,
    );
  }
  stopParticlesWhileRunning(STOP_PARTICLES_AFTER_RESUME_MS);
};

const resumeGame = () => {
  updateState({ isOverlayOpen: false });
  showResumeCover();
  invokeMain('game:resume');
};

export const openOverlay = async () => {
  if (getState().isOverlayOpen) return;
  updateState({ isOverlayOpen: true });
  hideConsoleTransition();
  const game = findRunningGame();
  const emulator = game ? findEmulatorForGame(getState(), game) : {};
  endLaunchScreen();
  restoreParticles();
  const choice = await openQuickMenu({ game, emulator });
  if (choice === OVERLAY_EXTERNAL_CLOSE) return;
  if (choice === 'kill') {
    updateState({ isOverlayOpen: false });
    if (getState().consoleMode) showConsoleTransition();
    else showLaunchCover(game ? game.title : '', 'Fechando o jogo');
    invokeMain('game:kill');
    return;
  }
  resumeGame();
};

const closeOverlayMenu = () => {
  const top = getTopModal();
  if (top && top.box.classList.contains('quick-menu')) closeModal(OVERLAY_EXTERNAL_CLOSE);
};

export const closeOverlay = () => {
  if (!getState().isOverlayOpen) return;
  updateState({ isOverlayOpen: false });
  closeOverlayMenu();
  if (getState().isGameRunning) showResumeCover();
  else hideConsoleTransition(CONSOLE_TRANSITION_REVEAL_MS);
};

const showSessionToast = (gameState, game) => {
  const image = game && game.cover;
  if (gameState.error) {
    showToast('Erro ao executar o emulador', gameState.error, { kind: 'crash', ms: 7000, image });
  } else if (gameState.code && gameState.duration < CRASH_WINDOW_MS) {
    showToast(
      'O emulador fechou inesperadamente',
      `Código ${gameState.code}. Verifique BIOS, executável e argumentos em Configurações.`,
      { kind: 'crash', ms: 7000, image },
    );
  } else if (gameState.duration > LONG_SESSION_MS) {
    showToast(
      game ? game.title : 'Sessão encerrada',
      `Você jogou por ${formatDuration(gameState.duration)}.`,
      { kind: 'session', image },
    );
  }
};

export const handleGameState = (gameState) => {
  if (gameState.running) return;
  if (pendingLaunchTransition) {
    clearTimeout(pendingLaunchTransition);
    pendingLaunchTransition = null;
  }
  if (getState().isOverlayOpen) {
    updateState({ isOverlayOpen: false });
    closeOverlayMenu();
  }
  updateState({ isGameRunning: false, isLaunching: false });
  if (gameState.stats) storeGameStats(gameState.id, gameState.stats);
  if (getState().consoleMode) hideConsoleTransition(CONSOLE_TRANSITION_REVEAL_MS);
  else endLaunchScreen();
  endLaunchExit();
  restoreParticles();
  runCommand('refreshHome', gameState.id);
  runCommand('refreshLibrary');
  if (getState().view === 'home' && getNavScope() === queryOne('#app')) {
    focusElement(runCommand('getHomeRow'), { silent: true, noScroll: true });
  }
  showSessionToast(gameState, findGame(getState(), gameState.id));
};
