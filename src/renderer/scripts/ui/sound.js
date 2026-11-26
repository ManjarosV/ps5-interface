import { DEFAULT_VOLUME, MOVE_SOUND_THROTTLE_MS } from '../constants/ui.js';
import { getState } from '../core/store.js';

let audioContext = null;
let masterGain = null;
let lastMoveAt = 0;

const SOUND_NAMES = [
  'move',
  'edge',
  'select',
  'back',
  'toggle',
  'open',
  'notify',
  'launch',
  'boot',
  'consoleBoot',
  'sessionReady',
  'overlayOpen',
  'overlayClose',
  'error',
  'trophy',
  'dialogYes',
  'dialogNo',
  'powerOff',
  'homeAmbient',
];
const SAMPLE_EXTENSIONS = ['.mp3', '.wav', '.ogg'];
const sampleBuffers = new Map();

const ensureAudioContext = () => {
  const { config } = getState();
  if (!config || !config.sounds) return null;
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioContext = new AudioContextClass();
    const toneFilter = audioContext.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.value = 6500;
    toneFilter.Q.value = 0.4;
    const limiter = audioContext.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.knee.value = 12;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.14;
    masterGain = audioContext.createGain();
    masterGain.connect(toneFilter).connect(limiter).connect(audioContext.destination);
  }
  const volume = Math.max(0, Math.min(100, config.volume ?? DEFAULT_VOLUME)) / 100;
  masterGain.gain.value = Math.pow(volume, 1.4) * 0.85;
  if (audioContext.state === 'suspended') audioContext.resume()?.catch?.(() => {});
  return audioContext;
};

const playTone = (
  frequency,
  {
    duration = 0.06,
    type = 'sine',
    gain = 0.04,
    at = 0,
    slideTo = null,
    attack = 0.002,
  } = {},
) => {
  const context = ensureAudioContext();
  if (!context) return;
  const startAt = context.currentTime + at;
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, startAt + duration);
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.linearRampToValueAtTime(gain, startAt + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(envelope).connect(masterGain);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.02);
};

/* Dry, filtered transient: the soft "tock" body of the shell UI clicks. */
const playNoiseBurst = ({
  at = 0,
  duration = 0.028,
  gain = 0.04,
  frequency = 1800,
  sweepTo = null,
  q = 1.1,
} = {}) => {
  const context = ensureAudioContext();
  if (!context) return;
  const startAt = context.currentTime + at;
  const frames = Math.max(1, Math.floor(context.sampleRate * duration));
  const buffer = context.createBuffer(1, frames, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < frames; index += 1) samples[index] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = q;
  filter.frequency.setValueAtTime(frequency, startAt);
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, startAt + duration);
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.linearRampToValueAtTime(gain, startAt + 0.002);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  source.connect(filter).connect(envelope).connect(masterGain);
  source.start(startAt);
  source.stop(startAt + duration + 0.01);
};

const playClick = ({ at = 0, strength = 1 } = {}) => {
  playNoiseBurst({ at, duration: 0.03, gain: 0.05 * strength, frequency: 1500, sweepTo: 900 });
  playTone(330, { at, duration: 0.055, gain: 0.055 * strength, slideTo: 210 });
  playTone(2600, { at: at + 0.012, duration: 0.018, gain: 0.018 * strength, type: 'triangle' });
};

const playSoftTick = ({ at = 0, strength = 1 } = {}) => {
  playNoiseBurst({ at, duration: 0.018, gain: 0.03 * strength, frequency: 3200, q: 1.6 });
  playTone(1800, { at, duration: 0.022, gain: 0.016 * strength, type: 'triangle' });
};

const playWhoosh = ({ at = 0, duration = 0.35, gain = 0.035 } = {}) => {
  playNoiseBurst({
    at,
    duration,
    gain,
    frequency: 260,
    sweepTo: 2200,
    q: 0.7,
  });
};

const playMove = () => {
  const now = performance.now();
  if (now - lastMoveAt < MOVE_SOUND_THROTTLE_MS) return;
  lastMoveAt = now;
  playSoftTick({ strength: 0.72 });
  playTone(1150, { duration: 0.022, gain: 0.014, type: 'triangle' });
};

const SOUNDS = {
  move: playMove,
  edge: () => {
    playNoiseBurst({ duration: 0.032, gain: 0.028, frequency: 620 });
    playTone(180, { duration: 0.07, gain: 0.03, slideTo: 130 });
  },
  select: () => {
    playClick();
    playSoftTick({ at: 0.055, strength: 0.85 });
    playTone(720, { at: 0.05, duration: 0.07, gain: 0.026, slideTo: 540 });
  },
  back: () => {
    playClick({ strength: 0.75 });
    playTone(480, { at: 0.02, duration: 0.085, gain: 0.03, slideTo: 280 });
  },
  toggle: () => {
    playClick({ strength: 0.8 });
    playSoftTick({ at: 0.035, strength: 0.6 });
  },
  open: () => {
    playSoftTick({ strength: 0.8 });
    playClick({ at: 0.045, strength: 0.7 });
  },
  notify: () => {
    playSoftTick();
    playTone(880, { at: 0.03, duration: 0.1, gain: 0.028 });
    playTone(1174, { at: 0.11, duration: 0.14, gain: 0.024 });
  },
  launch: () => {
    playWhoosh({ duration: 0.32, gain: 0.028 });
    playClick({ at: 0.04, strength: 0.9 });
    playSoftTick({ at: 0.18, strength: 0.7 });
  },
  boot: () => {
    playWhoosh({ duration: 0.9, gain: 0.018 });
    [392, 523.3, 659.3].forEach((frequency, index) =>
      playTone(frequency, {
        at: 0.12 + index * 0.13,
        duration: 0.55,
        gain: 0.026,
        attack: 0.06,
      }),
    );
  },
  consoleBoot: () => {
    playWhoosh({ duration: 1.3, gain: 0.022 });
    playTone(196, { at: 0.1, duration: 1.6, gain: 0.03, attack: 0.3 });
    [261.6, 329.6, 392].forEach((frequency, index) =>
      playTone(frequency, {
        at: 0.35 + index * 0.18,
        duration: 0.9,
        gain: 0.024,
        attack: 0.12,
      }),
    );
    playSoftTick({ at: 1.15, strength: 0.5 });
  },
  /* Original session cues: slow fades, no console sample or trademark tone. */
  sessionReady: () => {
    playWhoosh({ duration: 0.42, gain: 0.014 });
    [329.6, 440, 554.4].forEach((frequency, index) =>
      playTone(frequency, {
        at: 0.06 + index * 0.09,
        duration: 0.5,
        gain: 0.02,
        attack: 0.09,
      }),
    );
  },
  overlayOpen: () => {
    playTone(392, { duration: 0.22, gain: 0.022, slideTo: 587.3, attack: 0.05 });
    playWhoosh({ duration: 0.2, gain: 0.012 });
  },
  overlayClose: () => {
    playTone(587.3, { duration: 0.18, gain: 0.02, slideTo: 392, attack: 0.03 });
    playSoftTick({ at: 0.1, strength: 0.45 });
  },
  /* Fallbacks only; the PS5 samples override these when present. */
  error: () => {
    playTone(220, { duration: 0.22, gain: 0.03, slideTo: 165, attack: 0.01 });
  },
  trophy: () => {
    playTone(659.3, { duration: 0.18, gain: 0.024 });
    playTone(880, { at: 0.12, duration: 0.3, gain: 0.022 });
  },
  dialogYes: () => playSoftTick({ strength: 0.8 }),
  dialogNo: () => playTone(330, { duration: 0.12, gain: 0.02, slideTo: 220 }),
  powerOff: () => {
    playTone(330, { duration: 0.5, gain: 0.025, slideTo: 110, attack: 0.06 });
  },
};

/* Optional: drop real console UI samples in src/renderer/sounds to override the synth. */
const loadSample = async (name) => {
  const context = ensureAudioContext();
  if (!context) return null;
  for (const extension of SAMPLE_EXTENSIONS) {
    try {
      const url = new URL(`./sounds/${name}${extension}`, document.baseURI);
      const response = await fetch(url, { cache: 'force-cache' });
      if (!response.ok) continue;
      const data = await response.arrayBuffer();
      const buffer = await context.decodeAudioData(data);
      sampleBuffers.set(name, buffer);
      return buffer;
    } catch {
      /* Missing/invalid sample: keep the synthesized fallback. */
    }
  }
  sampleBuffers.set(name, null);
  return null;
};

/* Boot cue must be decoded before the first frame asks for it. */
export const preloadSounds = async () => {
  if (!sampleBuffers.has('boot')) await loadSample('boot');
  await Promise.all(
    SOUND_NAMES.filter((name) => name !== 'boot' && !sampleBuffers.has(name)).map((name) =>
      loadSample(name),
    ),
  );
};

const playSample = (name) => {
  const buffer = sampleBuffers.get(name);
  if (!buffer) return false;
  const context = ensureAudioContext();
  if (!context) return false;
  const startAt = context.currentTime;
  const duration = buffer.duration;
  const fadeIn = Math.min(0.06, duration / 4);
  const fadeOut = Math.min(0.18, duration / 4);
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.linearRampToValueAtTime(1, startAt + fadeIn);
  envelope.gain.setValueAtTime(1, startAt + Math.max(fadeIn, duration - fadeOut));
  envelope.gain.linearRampToValueAtTime(0.0001, startAt + duration);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(envelope).connect(masterGain);
  source.start(startAt);
  source.stop(startAt + duration);
  return true;
};

export const playSound = (name) => {
  if (!SOUNDS[name]) return;
  if (!playSample(name)) SOUNDS[name]();
};

/* Short confirmation beep with its own volume (0 = muted), independent of
   the UI cue bus so it behaves like the console's hardware beep. */
export const playBeep = () => {
  const { config } = getState();
  if (!config || !config.sounds) return;
  const level =
    Math.max(0, Math.min(100, config.beepVolume ?? config.volume ?? DEFAULT_VOLUME)) / 100;
  if (level <= 0) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  if (!audioContext) audioContext = new AudioContextClass();
  if (audioContext.state === 'suspended') audioContext.resume()?.catch?.(() => {});
  const gain = audioContext.createGain();
  gain.gain.value = Math.pow(level, 1.4) * 0.12;
  gain.connect(audioContext.destination);
  const osc = audioContext.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 880;
  osc.connect(gain);
  osc.start();
  osc.stop(audioContext.currentTime + 0.09);
};

/* Home ambience is a looping bed, kept separate from the one-shot cues. */
let ambientSource = null;
let ambientGain = null;
let ambientLoading = null;
let ambientRequested = false;
const AMBIENT_LEVEL = 0.18;
const AMBIENT_FADE_IN_S = 1.4;
const AMBIENT_FADE_OUT_S = 0.45;

const loadAmbient = async () => {
  if (!ambientLoading) ambientLoading = loadSample('homeAmbient');
  return ambientLoading;
};

export const startAmbient = async () => {
  if (ambientRequested) return;
  ambientRequested = true;
  const buffer = await loadAmbient();
  const context = ensureAudioContext();
  if (!ambientRequested || !buffer || !context || ambientSource) return;
  const startAt = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(AMBIENT_LEVEL, startAt + AMBIENT_FADE_IN_S);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(gain).connect(masterGain);
  source.start(startAt);
  ambientSource = source;
  ambientGain = gain;
};

export const stopAmbient = (fadeSeconds = AMBIENT_FADE_OUT_S) => {
  ambientRequested = false;
  if (!ambientSource || !ambientGain || !audioContext) return;
  const source = ambientSource;
  const gain = ambientGain;
  ambientSource = null;
  ambientGain = null;
  const now = audioContext.currentTime;
  const fade = Math.max(0.05, fadeSeconds);
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), now);
  gain.gain.linearRampToValueAtTime(0.0001, now + fade);
  source.stop(now + fade + 0.02);
};
