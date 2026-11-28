import koffi from 'koffi';

const SW_HIDE = 0;
const SW_RESTORE = 9;
const SW_SHOW = 5;
const SW_MAXIMIZE = 3;
const SM_CXSCREEN = 0;
const SM_CYSCREEN = 1;
const ASFW_ANY = 0xffffffff;
const HWND_TOPMOST = BigInt(-1);
const HWND_NOTOPMOST = BigInt(-2);
const HWND_BOTTOM = BigInt(1);
const SWP_NOMOVE = 0x0002;
const SWP_NOSIZE = 0x0001;
const SWP_SHOWWINDOW = 0x0040;
const SWP_NOACTIVATE = 0x0010;
const SWP_NOOWNERZORDER = 0x0200;
const VK_F11 = 0x7a;
const VK_MENU = 0x12;
const KEYEVENTF_KEYUP = 0x0002;
const SWP_FRAMECHANGED = 0x0020;
const GWL_STYLE = -16;
const WS_POPUP = -2147483648;
const WS_VISIBLE = 0x10000000;
const WS_CAPTION = 0x00c00000;
const WS_THICKFRAME = 0x00040000;
const WS_SYSMENU = 0x00080000;
const WS_MINIMIZEBOX = 0x00020000;
const WS_MAXIMIZEBOX = 0x00010000;

let windowFunctions = null;

const bindWindowFunctions = () => {
  if (windowFunctions) return windowFunctions;
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const HWND = koffi.pointer('HWND', koffi.opaque());
  const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(HWND hwnd, long lParam)');
  const RECT = koffi.struct('RECT', {
    left: 'long',
    top: 'long',
    right: 'long',
    bottom: 'long',
  });
  windowFunctions = {
    getCurrentThreadId: kernel32.func('__stdcall', 'GetCurrentThreadId', 'uint32', []),
    getSystemMetrics: user32.func('__stdcall', 'GetSystemMetrics', 'int', ['int']),
    getForegroundWindow: user32.func('__stdcall', 'GetForegroundWindow', HWND, []),
    getWindowRect: user32.func('__stdcall', 'GetWindowRect', 'bool', [
      HWND,
      `_Out_ ${RECT.name} *`,
    ]),
    /* Returns the owning thread id; the process id is written to the out parameter. */
    getWindowThreadProcessId: user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', [
      HWND,
      '_Out_ uint32 *',
    ]),
    isWindowVisible: user32.func('__stdcall', 'IsWindowVisible', 'bool', [HWND]),
    isIconic: user32.func('__stdcall', 'IsIconic', 'bool', [HWND]),
    enumWindows: user32.func('__stdcall', 'EnumWindows', 'bool', [
      koffi.pointer(EnumWindowsProc),
      'long',
    ]),
    showWindow: user32.func('__stdcall', 'ShowWindow', 'bool', [HWND, 'int']),
    bringWindowToTop: user32.func('__stdcall', 'BringWindowToTop', 'bool', [HWND]),
    setActiveWindow: user32.func('__stdcall', 'SetActiveWindow', HWND, [HWND]),
    setFocus: user32.func('__stdcall', 'SetFocus', HWND, [HWND]),
    setForegroundWindow: user32.func('__stdcall', 'SetForegroundWindow', 'bool', [HWND]),
    switchToThisWindow: user32.func('__stdcall', 'SwitchToThisWindow', 'void', [HWND, 'bool']),
    allowSetForegroundWindow: user32.func('__stdcall', 'AllowSetForegroundWindow', 'bool', [
      'uint32',
    ]),
    attachThreadInput: user32.func('__stdcall', 'AttachThreadInput', 'bool', [
      'uint32',
      'uint32',
      'bool',
    ]),
    setWindowPos: user32.func('__stdcall', 'SetWindowPos', 'bool', [
      HWND,
      HWND,
      'int',
      'int',
      'int',
      'int',
      'uint32',
    ]),
    keyEvent: user32.func('__stdcall', 'keybd_event', 'void', [
      'uint8',
      'uint8',
      'uint32',
      'void *',
    ]),
    findWindow: user32.func('__stdcall', 'FindWindowA', 'void *', ['string', 'string']),
    getWindowText: user32.func('__stdcall', 'GetWindowTextW', 'int', ['void *', 'void *', 'int']),
    getWindowLong: user32.func('__stdcall', 'GetWindowLongW', 'int32', ['void *', 'int']),
    setWindowLong: user32.func('__stdcall', 'SetWindowLongW', 'int32', [
      'void *',
      'int',
      'int32',
    ]),
  };
  return windowFunctions;
};

const sameHandle = (left, right) => String(left ?? 0) === String(right ?? 0);

const windowInfo = (functions, hwnd) => {
  const pid = [0];
  const threadId = functions.getWindowThreadProcessId(hwnd, pid);
  return { threadId, processId: pid[0] };
};

const windowProcessId = (functions, hwnd) => windowInfo(functions, hwnd).processId;

const windowArea = (functions, hwnd) => {
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!functions.getWindowRect(hwnd, rect)) return 0;
  return Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);
};

const enumerateGameWindows = (functions, ids, callback, includeHidden = false) => {
  functions.enumWindows((hwnd) => {
    try {
      if (!includeHidden && !functions.isWindowVisible(hwnd)) return true;
      if (!ids.has(windowProcessId(functions, hwnd))) return true;
      return callback(hwnd);
    } catch {
      return true;
    }
  }, 0);
};

const normalizeIds = (processIds) =>
  new Set([...(processIds || [])].filter((pid) => Number.isInteger(pid) && pid > 0));

const loadFunctions = () => {
  try {
    return bindWindowFunctions();
  } catch (error) {
    console.error('Failed to load window APIs', error);
    return null;
  }
};

/* Finds the largest visible window belonging to the launched game. */
export const findGameWindow = (processIds, { includeHidden = false } = {}) => {
  const ids = normalizeIds(processIds);
  if (!ids.size) return null;
  const functions = loadFunctions();
  if (!functions) return null;
  let best = null;
  let bestArea = 0;
  enumerateGameWindows(functions, ids, (hwnd) => {
    const area = windowArea(functions, hwnd);
    if (area > bestArea) {
      best = hwnd;
      bestArea = area;
    }
    return true;
  }, includeHidden);
  return best;
};

const WINDOW_TITLE_CHARS = 512;

export const getWindowTitle = (hwnd) => {
  if (!hwnd) return '';
  const functions = loadFunctions();
  if (!functions) return '';
  try {
    const buffer = Buffer.alloc(WINDOW_TITLE_CHARS * 2);
    const length = functions.getWindowText(hwnd, buffer, WINDOW_TITLE_CHARS);
    if (!length) return '';
    return buffer.subarray(0, length * 2).toString('utf16le').replace(/\0+$/g, '');
  } catch {
    return '';
  }
};

/* Top-level visible windows, used to spot the browser auth page opened by a game. */
export const listVisibleWindows = () => {
  const functions = loadFunctions();
  if (!functions) return [];
  const windows = [];
  try {
    functions.enumWindows((hwnd) => {
      try {
        if (functions.isWindowVisible(hwnd) || functions.isIconic(hwnd)) {
          windows.push({ hwnd, title: getWindowTitle(hwnd), processId: windowProcessId(functions, hwnd) });
        }
      } catch {
        /* Skip windows that vanish while we enumerate. */
      }
      return true;
    }, 0);
  } catch (error) {
    console.error('Failed to enumerate windows', error);
  }
  return windows;
};

/* Hide the game from its very first frame until the handoff is complete. */
export const hideGameWindow = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  try {
    return functions.showWindow(hwnd, SW_HIDE);
  } catch {
    return false;
  }
};

export const showGameWindow = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  try {
    return functions.showWindow(hwnd, SW_RESTORE);
  } catch {
    return false;
  }
};

const taskbarHandle = () => {
  const functions = loadFunctions();
  if (!functions) return null;
  try {
    return functions.findWindow('Shell_TrayWnd', null);
  } catch {
    return null;
  }
};

export const hideWindowsTaskbar = () => {
  const functions = loadFunctions();
  const hwnd = taskbarHandle();
  if (!functions || !hwnd) return false;
  try {
    return functions.showWindow(hwnd, SW_HIDE);
  } catch {
    return false;
  }
};

export const showWindowsTaskbar = () => {
  const functions = loadFunctions();
  const hwnd = taskbarHandle();
  if (!functions || !hwnd) return false;
  try {
    return functions.showWindow(hwnd, SW_SHOW);
  } catch {
    return false;
  }
};

/* F11-style borderless fullscreen, independent of the game's own hotkey. */
export const forceGameFullscreen = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  try {
    const style = functions.getWindowLong(hwnd, GWL_STYLE);
    const borderless =
      (style &
        ~(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)) |
      WS_POPUP |
      WS_VISIBLE;
    functions.setWindowLong(hwnd, GWL_STYLE, borderless);
    const width = functions.getSystemMetrics(SM_CXSCREEN);
    const height = functions.getSystemMetrics(SM_CYSCREEN);
    return functions.setWindowPos(
      hwnd,
      HWND_NOTOPMOST,
      0,
      0,
      width,
      height,
      SWP_FRAMECHANGED | SWP_SHOWWINDOW,
    );
  } catch {
    return false;
  }
};

export const setWindowTopmost = (hwnd, topmost) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  try {
    const flags = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW;
    return functions.setWindowPos(
      hwnd,
      topmost ? HWND_TOPMOST : HWND_NOTOPMOST,
      0,
      0,
      0,
      0,
      flags,
    );
  } catch {
    return false;
  }
};

/* While the shell waits for game audio, the game window stays behind it. */
export const sendGameWindowToBack = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  try {
    const flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
    return functions.setWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, flags);
  } catch {
    return false;
  }
};

/* RPCS3/Longshot use F11 for fullscreen; only send it when not filling the screen. */
export const makeGameFullscreen = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  const screenArea =
    functions.getSystemMetrics(SM_CXSCREEN) * functions.getSystemMetrics(SM_CYSCREEN);
  if (screenArea > 0 && windowArea(functions, hwnd) >= screenArea * 0.95) return true;
  try {
    functions.keyEvent(VK_F11, 0, 0, null);
    functions.keyEvent(VK_F11, 0, KEYEVENTF_KEYUP, null);
    return true;
  } catch {
    return false;
  }
};

/* Launchers (Riot Client, HoYoPlay, etc.) stay hidden behind the black screen. */
export const hideOtherGameWindows = (processIds, keepHwnd) => {
  const ids = normalizeIds(processIds);
  if (!ids.size) return;
  const functions = loadFunctions();
  if (!functions) return;
  enumerateGameWindows(functions, ids, (hwnd) => {
    if (!sameHandle(hwnd, keepHwnd)) functions.showWindow(hwnd, SW_HIDE);
    return true;
  });
};

export const isForegroundWindow = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  return sameHandle(functions.getForegroundWindow(), hwnd);
};

/*
 * Forces the game window in front of the console shell. SetForegroundWindow alone is
 * rejected by Windows when the shell is not the active process, so attach to the
 * foreground thread (not its process id) and use the full bring-to-front sequence.
 */
export const focusGameWindow = (hwnd) => {
  if (!hwnd) return false;
  const functions = loadFunctions();
  if (!functions) return false;
  let attached = false;
  let foregroundThread = 0;
  try {
    if (functions.isIconic(hwnd)) functions.showWindow(hwnd, SW_RESTORE);
    functions.showWindow(hwnd, SW_SHOW);
    const screenArea =
      functions.getSystemMetrics(SM_CXSCREEN) * functions.getSystemMetrics(SM_CYSCREEN);
    if (screenArea > 0 && windowArea(functions, hwnd) < screenArea * 0.95) {
      functions.showWindow(hwnd, SW_MAXIMIZE);
    }

    const currentThread = functions.getCurrentThreadId();
    const foregroundWindow = functions.getForegroundWindow();
    if (foregroundWindow) foregroundThread = windowInfo(functions, foregroundWindow).threadId;
    if (foregroundThread && foregroundThread !== currentThread) {
      attached = functions.attachThreadInput(currentThread, foregroundThread, true);
    }
    functions.allowSetForegroundWindow(ASFW_ANY);

    functions.bringWindowToTop(hwnd);
    const flags = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW;
    functions.setWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
    /* Windows recusa SetForegroundWindow quando outro processo tem o foco.
       Um Alt sintetizado libera a restricao sem alterar o jogo. */
    functions.keyEvent(VK_MENU, 0, 0, null);
    functions.setForegroundWindow(hwnd);
    functions.keyEvent(VK_MENU, 0, KEYEVENTF_KEYUP, null);
    functions.setActiveWindow(hwnd);
    functions.setFocus(hwnd);
    functions.switchToThisWindow(hwnd, true);
    const focused = isForegroundWindow(hwnd);
    functions.setWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, flags);
    return focused;
  } catch (error) {
    console.error('Failed to focus game window', error);
    return false;
  } finally {
    if (attached && foregroundThread) {
      try {
        functions.attachThreadInput(functions.getCurrentThreadId(), foregroundThread, false);
      } catch {
        /* Ignore cleanup failures; Windows detaches when either thread exits. */
      }
    }
  }
};
