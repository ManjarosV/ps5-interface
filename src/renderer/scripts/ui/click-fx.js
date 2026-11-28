import { queryOne } from '../core/dom.js';

const MIN_INTERVAL_MS = 70;
const PULSE_MS = 620;
const AURORA_MS = 780;
const ACTIVATION_KEYS = new Set(['Enter', ' ', 'Spacebar', 'Accept']);
const FX_IGNORED_ZONES = '#topbar, #welcome, #session-intro, #first-run-intro';

let pulse = null;
let aurora = null;
let isBound = false;
let lastAt = 0;

/* The shell has its own motion setting (body.no-motion); Electron reports the
   OS reduced-motion query as true in this environment, so don't double-gate it. */
const motionAllowed = () => !document.body.classList.contains('no-motion');

const cancelAnimations = (element) => {
  element?.getAnimations().forEach((animation) => animation.cancel());
};

const play = (x, y) => {
  if (!isBound || !motionAllowed()) return;
  const now = performance.now();
  if (now - lastAt < MIN_INTERVAL_MS) return;
  lastAt = now;

  const px = `${Math.round(x)}px`;
  const py = `${Math.round(y)}px`;
  for (const layer of [pulse, aurora]) {
    layer?.style.setProperty('--fx-x', px);
    layer?.style.setProperty('--fx-y', py);
    cancelAnimations(layer);
  }

  pulse?.animate(
    [
      { opacity: 0, transform: 'translate(-50%, -50%) scale(0.25)' },
      { opacity: 0.55, offset: 0.26, transform: 'translate(-50%, -50%) scale(0.78)' },
      { opacity: 0, transform: 'translate(-50%, -50%) scale(1.32)' },
    ],
    { duration: PULSE_MS, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'both' },
  );

  aurora?.animate(
    [
      { opacity: 0, transform: 'scale(0.88)' },
      { opacity: 0.34, offset: 0.32, transform: 'scale(1)' },
      { opacity: 0, transform: 'scale(1.08)' },
    ],
    { duration: AURORA_MS, easing: 'cubic-bezier(.22, .61, .36, 1)', fill: 'both' },
  );
};

const onPointerDown = (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.target?.closest?.(FX_IGNORED_ZONES)) return;
  play(event.clientX, event.clientY);
};

const onKeyDown = (event) => {
  if (!ACTIVATION_KEYS.has(event.key)) return;
  triggerClickFx();
};

/* Also used by gamepad/keyboard button routing so controller actions get the
   same background response as a mouse click — without scaling any element. */
export const triggerClickFx = () => {
  play(window.innerWidth / 2, window.innerHeight / 2);
};

export const initClickFx = () => {
  if (isBound) return;
  pulse = queryOne('#fx-pulse');
  aurora = queryOne('#fx-aurora');
  if (!pulse || !aurora) return;
  isBound = true;
  document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
  document.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
};
