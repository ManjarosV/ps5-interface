/* WASAPI loopback level detector.

   The shell holds its handoff screen until the game itself starts producing
   audio. This captures the default render endpoint (what the user hears), not
   a microphone, so a game loading screen never leaks through. No sound from
   the shell is counted: callers start the watch after their launch cue. */

import koffi from 'koffi';

koffi.struct('PS5_SHELL_GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: 'uint8[8]',
});

const makeGuid = (text) => {
  const hex = text.replace(/[{}~-]/g, '');
  return {
    Data1: parseInt(hex.slice(0, 8), 16),
    Data2: parseInt(hex.slice(8, 12), 16),
    Data3: parseInt(hex.slice(12, 16), 16),
    Data4: Array.from({ length: 8 }, (_, index) =>
      parseInt(hex.slice(16 + index * 2, 18 + index * 2), 16),
    ),
  };
};

const CLSID_MM_DEVICE_ENUMERATOR = makeGuid('BCDE0395-E52F-467C-8E3D-C4579291692E');
const IID_MM_DEVICE_ENUMERATOR = makeGuid('A95664D2-9614-4F35-A746-DE8DB63617E6');
const IID_AUDIO_CLIENT = makeGuid('1CB9AD4C-DBFA-4C32-B178-C2F568A703B2');
const IID_AUDIO_CAPTURE_CLIENT = makeGuid('C8ADBD64-E71E-48A0-A4DE-185C395CD317');

const E_RENDER = 0;
const E_MULTIMEDIA = 1;
const CLSCTX_INPROC_SERVER = 1;
const SHARE_MODE_SHARED = 0;
const STREAM_FLAG_LOOPBACK = 0x00020000;
const BUFFER_FLAG_SILENT = 0x2;
const BUFFER_DURATION_NS = 10000000n;

const PROTOS = {
  getDefaultEndpoint: koffi.proto('__stdcall', 'uint32', [
    'void *',
    'int32',
    'int32',
    '_Out_ void **',
  ]),
  activate: koffi.proto('__stdcall', 'uint32', [
    'void *',
    'const PS5_SHELL_GUID *',
    'uint32',
    'void *',
    '_Out_ void **',
  ]),
  getMixFormat: koffi.proto('__stdcall', 'uint32', ['void *', '_Out_ void **']),
  initialize: koffi.proto('__stdcall', 'uint32', [
    'void *',
    'int32',
    'uint32',
    'int64',
    'int64',
    'void *',
    'void *',
  ]),
  getService: koffi.proto('__stdcall', 'uint32', [
    'void *',
    'const PS5_SHELL_GUID *',
    '_Out_ void **',
  ]),
  noArgs: koffi.proto('__stdcall', 'uint32', ['void *']),
  nextPacket: koffi.proto('__stdcall', 'uint32', ['void *', '_Out_ uint32 *']),
  getBuffer: koffi.proto('__stdcall', 'uint32', [
    'void *',
    '_Out_ void **',
    '_Out_ uint32 *',
    '_Out_ uint32 *',
    '_Out_ uint64 *',
    '_Out_ uint64 *',
  ]),
  releaseBuffer: koffi.proto('__stdcall', 'uint32', ['void *', 'uint32']),
};

let devices = null;

const vtableMethod = (instance, index) =>
  koffi.decode(koffi.decode(instance, 'void *') + BigInt(index * 8), 'void *');

const setup = () => {
  if (devices) return devices;
  try {
    const ole32 = koffi.load('ole32.dll');
    const coInitializeEx = ole32.func(
      'int32 __stdcall CoInitializeEx(void *pvReserved, uint32 dwCoInit)',
    );
    const coCreateInstance = ole32.func(
      'int32 __stdcall CoCreateInstance(const PS5_SHELL_GUID *rclsid, void *pUnkOuter, uint32 dwClsContext, const PS5_SHELL_GUID *riid, _Out_ void **ppv)',
    );
    coInitializeEx(null, 0x2);

    const enumeratorOut = [null];
    if (
      coCreateInstance(
        CLSID_MM_DEVICE_ENUMERATOR,
        null,
        CLSCTX_INPROC_SERVER,
        IID_MM_DEVICE_ENUMERATOR,
        enumeratorOut,
      ) !== 0 ||
      !enumeratorOut[0]
    ) {
      return null;
    }
    const enumerator = enumeratorOut[0];

    const deviceOut = [null];
    if (
      koffi.call(
        vtableMethod(enumerator, 4),
        PROTOS.getDefaultEndpoint,
        enumerator,
        E_RENDER,
        E_MULTIMEDIA,
        deviceOut,
      ) !== 0 ||
      !deviceOut[0]
    ) {
      return null;
    }
    const device = deviceOut[0];

    const clientOut = [null];
    if (
      koffi.call(
        vtableMethod(device, 3),
        PROTOS.activate,
        device,
        IID_AUDIO_CLIENT,
        CLSCTX_INPROC_SERVER,
        null,
        clientOut,
      ) !== 0 ||
      !clientOut[0]
    ) {
      return null;
    }
    const client = clientOut[0];

    const formatOut = [null];
    if (
      koffi.call(vtableMethod(client, 8), PROTOS.getMixFormat, client, formatOut) !== 0 ||
      !formatOut[0]
    ) {
      return null;
    }
    const format = formatOut[0];
    if (
      koffi.call(
        vtableMethod(client, 3),
        PROTOS.initialize,
        client,
        SHARE_MODE_SHARED,
        STREAM_FLAG_LOOPBACK,
        BUFFER_DURATION_NS,
        0n,
        format,
        null,
      ) !== 0
    ) {
      return null;
    }

    const captureOut = [null];
    if (
      koffi.call(
        vtableMethod(client, 14),
        PROTOS.getService,
        client,
        IID_AUDIO_CAPTURE_CLIENT,
        captureOut,
      ) !== 0 ||
      !captureOut[0]
    ) {
      return null;
    }

    devices = {
      client,
      capture: captureOut[0],
      channels: Math.max(1, koffi.decode(format + 2n, 'uint16')),
      bits: koffi.decode(format + 14n, 'uint16'),
    };
    return devices;
  } catch {
    return null;
  }
};

const readRms = (data, frames, channels, bits) => {
  const count = Math.max(1, frames * channels);
  const samples =
    bits === 32
      ? koffi.decode(data, 'float', count)
      : koffi.decode(data, 'int16', count);
  let sum = 0;
  for (const sample of samples) {
    const value = bits === 32 ? sample : sample / 32768;
    sum += value * value;
  }
  return Math.sqrt(sum / count);
};

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* Resolves when the system render endpoint stays above `threshold` briefly. */
export const waitForGameAudio = async ({
  timeoutMs = 25000,
  graceMs = 900,
  threshold = 0.006,
  sustainedMs = 160,
  pollMs = 20,
  now = Date.now,
  sleep = defaultSleep,
  signal = null,
} = {}) => {
  const aborted = () => Boolean(signal?.aborted);
  const context = setup();
  if (!context) return { detected: false, reason: 'unavailable', peak: 0 };

  const { client, capture, channels, bits } = context;
  try {
    if (koffi.call(vtableMethod(client, 10), PROTOS.noArgs, client) !== 0) {
      return { detected: false, reason: 'unavailable', peak: 0 };
    }

    const started = now();
    let loudSince = 0;
    let peak = 0;
    let reason = 'timeout';
    await sleep(graceMs);
    if (aborted()) return { detected: false, reason: 'aborted', peak };

    while (!aborted() && now() - started < timeoutMs) {
      const packet = [0];
      koffi.call(vtableMethod(capture, 5), PROTOS.nextPacket, capture, packet);
      if (!packet[0]) {
        await sleep(pollMs);
        continue;
      }

      const data = [null];
      const frames = [0];
      const flags = [0];
      const position = [0n];
      const qpc = [0n];
      if (
        koffi.call(
          vtableMethod(capture, 3),
          PROTOS.getBuffer,
          capture,
          data,
          frames,
          flags,
          position,
          qpc,
        ) !== 0 ||
        !data[0]
      ) {
        await sleep(pollMs);
        continue;
      }

      const rms =
        !(flags[0] & BUFFER_FLAG_SILENT) && frames[0]
          ? readRms(data[0], frames[0], channels, bits)
          : 0;
      koffi.call(vtableMethod(capture, 4), PROTOS.releaseBuffer, capture, frames[0]);

      peak = Math.max(peak, rms);
      if (rms >= threshold) {
        if (!loudSince) loudSince = now();
        if (now() - loudSince >= sustainedMs) {
          reason = 'audio';
          break;
        }
      } else {
        loudSince = 0;
      }
    }

    if (aborted()) reason = 'aborted';
    return { detected: reason === 'audio', reason, peak };
  } finally {
    koffi.call(vtableMethod(client, 11), PROTOS.noArgs, client);
  }
};
