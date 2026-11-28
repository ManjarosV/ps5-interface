import { getConfig } from '../core/config-store.js';
import { appendLauncherLog } from '../core/launcher-log.js';
import { DEFAULT_AUTH_TITLE_PATTERNS } from '../defaults/default-config.js';
import {
  focusGameWindow,
  isForegroundWindow,
  listVisibleWindows,
} from './game-window.js';

/* Tentativas espacadas cobrem tanto o modo normal quanto o handoff do modo console. */
const FOCUS_DELAYS_MS = [2500, 5000, 8000, 11000, 14000, 17000, 21000, 26000];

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

const stop = () => {
  if (!watch) return;
  for (const timer of watch.timers) clearTimeout(timer);
  watch = null;
};

export const stopAuthWatch = stop;

export const startAuthWatch = (game) => {
  stop();
  const settings = authSettings();
  if (!settings.enabled) return;
  if (settings.gameIds.length && !settings.gameIds.includes(game?.id)) return;

  const timers = [];
  watch = { timers, gameId: game?.id, focused: 0 };

  for (const delay of FOCUS_DELAYS_MS) {
    timers.push(
      setTimeout(() => {
        if (!watch || watch.gameId !== game?.id) return;
        /* Caso a aba abra numa janela do navegador ja existente, o titulo muda;
           por isso casamos pelo titulo, nao pelo handle da janela. */
        const candidate = listVisibleWindows().find((entry) =>
          matchesTitle(entry.title, settings.titlePatterns),
        );
        if (!candidate) return;
        if (isForegroundWindow(candidate.hwnd)) return;
        if (focusGameWindow(candidate.hwnd)) {
          watch.focused += 1;
          appendLauncherLog(`AUTH window focused: "${candidate.title}"`);
        }
      }, delay),
    );
  }
};
