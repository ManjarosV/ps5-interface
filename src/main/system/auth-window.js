import { getConfig } from '../core/config-store.js';
import { appendLauncherLog } from '../core/launcher-log.js';
import { DEFAULT_AUTH_TITLE_PATTERNS } from '../defaults/default-config.js';
import { listRunningProcesses } from './processes.js';
import {
  focusGameWindow,
  listVisibleWindows,
  setWindowTopmost,
} from './game-window.js';

/* Alguns repacks demoram a abrir o navegador; cobre ate 60s apos o launch. */
const FOCUS_INTERVAL_MS = 1500;
const FOCUS_WINDOW_MS = 60000;
const FOCUS_START_MS = 2000;
/* Se a aba abrir em segundo plano o titulo da janela nao muda: nesse caso
   levantamos o navegador direto durante os primeiros segundos. */
const BROWSER_FALLBACK_ATTEMPTS = 12;

const BROWSER_EXECUTABLES = new Set([
  'firefox.exe',
  'chrome.exe',
  'msedge.exe',
  'opera.exe',
  'brave.exe',
  'vivaldi.exe',
  'chromium.exe',
]);

let watch = null;

const authSettings = () => {
  const settings = getConfig().authWindow || {};
  return {
    enabled: settings.enabled !== false,
    gameIds: Array.isArray(settings.gameIds) ? settings.gameIds : [],
    titlePatterns: Array.isArray(settings.titlePatterns) && settings.titlePatterns.length
      ? settings.titlePatterns
      : DEFAULT_AUTH_TITLE_PATTERNS,
  };
};

const matchesTitle = (title, patterns) => {
  const normalized = String(title || '').toLowerCase();
  return patterns.some((pattern) => {
    try {
      return new RegExp(pattern, 'i').test(normalized);
    } catch {
      return normalized.includes(String(pattern).toLowerCase());
    }
  });
};

const browserProcessIds = () => {
  const ids = new Set();
  try {
    for (const processInfo of listRunningProcesses()) {
      const name = processInfo.exe.split(/[\\/]/).pop().toLowerCase();
      if (BROWSER_EXECUTABLES.has(name)) ids.add(processInfo.pid);
    }
  } catch {
    /* Sem lista de processos, apenas a casagem por titulo sera usada. */
  }
  return ids;
};

const stop = () => {
  if (!watch) return;
  if (watch.topmostHwnd) setWindowTopmost(watch.topmostHwnd, false);
  for (const timer of watch.timers) clearTimeout(timer);
  watch = null;
};

export const stopAuthWatch = stop;

export const startAuthWatch = (game, { onFocus } = {}) => {
  stop();
  const settings = authSettings();
  if (!settings.enabled) return;
  if (settings.gameIds.length && !settings.gameIds.includes(game?.id)) return;

  appendLauncherLog(`AUTH watch started: ${game?.title || game?.id || '?'}`);
  let pollTimer = null;
  let attempts = 0;
  watch = { timers: [], gameId: game?.id, onFocus, topmostHwnd: null, lastLogged: '' };

  const raise = (entry, keepOnTop) => {
    /* O shell em modo console fica fullscreen e topmost; ele precisa sair da frente. */
    watch.onFocus?.();
    const focused = focusGameWindow(entry.hwnd);
    if (keepOnTop) {
      setWindowTopmost(entry.hwnd, true);
      watch.topmostHwnd = entry.hwnd;
    }
    const signature = `${entry.title}|${keepOnTop}`;
    if (signature !== watch.lastLogged) {
      watch.lastLogged = signature;
      appendLauncherLog(`AUTH ${keepOnTop ? 'window found' : 'browser fallback'}: "${entry.title}" focus=${focused}`);
    }
  };

  const attempt = () => {
    if (!watch || watch.gameId !== game?.id) return;
    attempts += 1;
    const windows = listVisibleWindows();

    /* Caso a aba abra numa janela do navegador ja existente, o titulo muda;
       por isso casamos pelo titulo, nao pelo handle da janela. */
    const titleMatch = windows.find((entry) => matchesTitle(entry.title, settings.titlePatterns));
    if (titleMatch) {
      raise(titleMatch, true);
      return;
    }

    if (watch.topmostHwnd) {
      setWindowTopmost(watch.topmostHwnd, false);
      watch.topmostHwnd = null;
    }
    if (attempts > BROWSER_FALLBACK_ATTEMPTS) return;
    const browsers = browserProcessIds();
    const browserWindow = windows.find((entry) => browsers.has(entry.processId));
    if (browserWindow) raise(browserWindow, false);
  };

  watch.timers.push(
    setTimeout(() => {
      if (!watch || watch.gameId !== game?.id) return;
      attempt();
      pollTimer = setInterval(attempt, FOCUS_INTERVAL_MS);
      watch.timers.push(pollTimer);
    }, FOCUS_START_MS),
  );
  watch.timers.push(setTimeout(stop, FOCUS_WINDOW_MS));
};
