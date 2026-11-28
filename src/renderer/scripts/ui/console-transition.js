import { CONSOLE_TRANSITION_FADE_MS } from '../constants/ui.js';
import { forceReflow, queryOne } from '../core/dom.js';

let hideTimer = null;

const getOverlay = () => queryOne('#console-transition');

/* Covers the shell instantly so launching a game never reveals a fading PS5 UI. */
export const showConsoleTransition = () => {
  clearTimeout(hideTimer);
  hideTimer = null;
  const overlay = getOverlay();
  if (!overlay) return;
  overlay.classList.add('instant');
  overlay.classList.remove('hidden', 'out', 'slow-enter');
  /* The launch handoff is pure black from the first frame. */
  overlay.classList.add('black');
  forceReflow(overlay);
  overlay.classList.remove('instant');
};

/* Launch: fade the shell to black slowly so the row/particles can be seen. */
export const fadeInConsoleTransition = () => {
  clearTimeout(hideTimer);
  hideTimer = null;
  const overlay = getOverlay();
  if (!overlay) return;
  overlay.classList.remove('instant');
  overlay.classList.add('black', 'slow-enter', 'out');
  overlay.classList.remove('hidden');
  forceReflow(overlay);
  overlay.classList.remove('out');
};

/* Keeps the black screen for `delayMs`, then reveals the shell with a soft fade. */
export const hideConsoleTransition = (delayMs = 0) => {
  clearTimeout(hideTimer);
  const overlay = getOverlay();
  if (!overlay || overlay.classList.contains('hidden')) return;
  overlay.classList.remove('slow-enter');
  forceReflow(overlay);
  const fadeOut = () => {
    overlay.classList.add('out');
    hideTimer = setTimeout(() => overlay.classList.add('hidden'), CONSOLE_TRANSITION_FADE_MS);
  };
  if (delayMs > 0) hideTimer = setTimeout(fadeOut, delayMs);
  else fadeOut();
};

/* Called when the game's audio arrives: kill the purple glow, go pure black. */
export const blackoutConsoleTransition = () => {
  const overlay = getOverlay();
  if (overlay && !overlay.classList.contains('hidden')) overlay.classList.add('black');
};

export const resetConsoleTransition = () => {
  clearTimeout(hideTimer);
  hideTimer = null;
  const overlay = getOverlay();
  if (overlay) overlay.classList.add('hidden', 'out', 'black');
  overlay?.classList.remove('slow-enter');
};
