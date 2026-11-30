import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, screen } from 'electron';
import {
  ALWAYS_ON_TOP_RELEASE_MS,
  APP_TITLE,
  MAX_WINDOW_HEIGHT,
  MAX_WINDOW_WIDTH,
  WINDOW_BACKGROUND_COLOR,
} from '../constants/app.js';

const SOURCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const FADE_DURATION_MS = 340;
const FADE_STEP_MS = 16;
const OVERLAY_WINDOW_OPACITY = 0.88;
const fadeStates = new WeakMap();

const cancelWindowFade = (window) => {
  const state = fadeStates.get(window);
  if (!state) return;
  clearInterval(state.timer);
  fadeStates.delete(window);
};

/* Crossfades the native window so hiding/restoring never snaps to the desktop. */
export const fadeWindowOpacity = (window, target, onDone) => {
  if (!isWindowAvailable(window)) return;
  cancelWindowFade(window);
  const start = window.getOpacity();
  if (Math.abs(start - target) < 0.01) {
    window.setOpacity(target);
    onDone?.();
    return;
  }
  const startedAt = Date.now();
  const timer = setInterval(() => {
    if (!isWindowAvailable(window)) {
      cancelWindowFade(window);
      return;
    }
    const progress = Math.min(1, (Date.now() - startedAt) / FADE_DURATION_MS);
    const eased = 1 - (1 - progress) ** 3;
    window.setOpacity(start + (target - start) * eased);
    if (progress >= 1) {
      cancelWindowFade(window);
      onDone?.();
    }
  }, FADE_STEP_MS);
  fadeStates.set(window, { timer });
};

const handleWindowKeys = (window) => (event, input) => {
  if (input.type !== 'keyDown') return;
  if (input.key === 'F11') {
    window.setFullScreen(!window.isFullScreen());
    event.preventDefault();
    return;
  }
  if (input.key === 'F12') {
    window.webContents.toggleDevTools();
    event.preventDefault();
  }
};

export const createMainWindow = ({ isFullscreen, onHidden }) => {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const window = new BrowserWindow({
    width: Math.min(MAX_WINDOW_WIDTH, width),
    height: Math.min(MAX_WINDOW_HEIGHT, height),
    fullscreen: isFullscreen,
    frame: false,
    show: false,
    backgroundColor: WINDOW_BACKGROUND_COLOR,
    title: APP_TITLE,
    icon: path.join(SOURCE_DIR, 'ps5-interface-icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(SOURCE_DIR, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  window.once('ready-to-show', () => window.show());
  window.on('hide', onHidden);
  window.on('minimize', onHidden);
  window.webContents.on('did-start-loading', onHidden);
  window.webContents.on('before-input-event', handleWindowKeys(window));
  return window;
};

export const loadRendererPage = (window) =>
  window.loadFile(path.join(SOURCE_DIR, 'renderer', 'index.html'));

export const isWindowAvailable = (window) => Boolean(window) && !window.isDestroyed();

export const sendToWindow = (window, channel, payload) => {
  if (isWindowAvailable(window)) window.webContents.send(channel, payload);
};

export const restoreMainWindow = (window, isFullscreen) => {
  if (!isWindowAvailable(window)) return;
  cancelWindowFade(window);
  const wasAway = window.isMinimized() || !window.isVisible();
  if (window.isMinimized()) window.restore();
  if (wasAway) window.setOpacity(0);
  window.show();
  if (isFullscreen) window.setFullScreen(true);
  window.setAlwaysOnTop(true);
  window.focus();
  setTimeout(() => {
    if (isWindowAvailable(window)) window.setAlwaysOnTop(false);
  }, ALWAYS_ON_TOP_RELEASE_MS);
  if (wasAway) fadeWindowOpacity(window, 1);
};

export const hideMainWindowForGame = (window, shouldHide) => {
  if (!isWindowAvailable(window)) return;
  fadeWindowOpacity(window, 0, () => {
    if (!isWindowAvailable(window)) return;
    window.setAlwaysOnTop(false);
    if (shouldHide) window.hide();
    else window.minimize();
    window.setOpacity(1);
  });
};

/* Overlay mode: the shell stays above the game until the player resumes. */
export const showMainWindowOverGame = (window, isFullscreen) => {
  if (!isWindowAvailable(window)) return;
  cancelWindowFade(window);
  if (window.isMinimized()) window.restore();
  window.show();
  if (isFullscreen) window.setFullScreen(true);
  window.setOpacity(OVERLAY_WINDOW_OPACITY);
  window.setAlwaysOnTop(true);
  window.focus();
};

/* The shell process stays alive; only its window steps aside for the fullscreen game. */
export const lowerMainWindowForGame = (window) => {
  if (!isWindowAvailable(window)) return;
  cancelWindowFade(window);
  window.setOpacity(1);
  window.setAlwaysOnTop(false);
  if (!window.isMinimized()) window.minimize();
};

export const restoreMainWindowInstantly = (window, isFullscreen) => {
  if (!isWindowAvailable(window)) return;
  cancelWindowFade(window);
  if (window.isMinimized()) window.restore();
  window.setOpacity(1);
  window.show();
  if (isFullscreen) window.setFullScreen(true);
  window.setAlwaysOnTop(true);
  window.focus();
  setTimeout(() => {
    if (isWindowAvailable(window)) window.setAlwaysOnTop(false);
  }, ALWAYS_ON_TOP_RELEASE_MS);
};
