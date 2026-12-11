import { createRequire } from 'node:module';
import { app, ipcMain } from 'electron';

const require = createRequire(import.meta.url);

const state = {
  status: 'idle', // idle|checking|available|downloading|downloaded|not-available|error|dev
  version: null,
  percent: 0,
  message: '',
  notes: '',
  checkedAt: 0,
};

let wired = false;

const emit = (send, patch) => {
  Object.assign(state, patch, { checkedAt: state.checkedAt || 0 });
  try { send?.('update:status', { ...state }); } catch { /* renderer not ready */ }
};

const loadUpdater = () => {
  // electron-updater is CJS; require() is the stable path from ESM main.
  const mod = require('electron-updater');
  return mod.autoUpdater || mod.default?.autoUpdater || mod;
};

export const initAutoUpdater = ({ sendToRenderer }) => {
  const send = typeof sendToRenderer === 'function' ? sendToRenderer : () => {};
  try {
    if (!app.isPackaged) {
      Object.assign(state, { status: 'dev', message: 'Auto-update desativado em dev.' });
      registerIpc(send, null);
      return;
    }

    const autoUpdater = loadUpdater();
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;

    autoUpdater.on('checking-for-update', () =>
      emit(send, { status: 'checking', message: 'Verificando atualizações...' }));
    autoUpdater.on('update-available', (info) =>
      emit(send, {
        status: 'available',
        version: info?.version ?? null,
        percent: 0,
        notes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : '',
        message: `Atualização ${info?.version ?? ''} disponível.`,
      }));
    autoUpdater.on('update-not-available', (info) =>
      emit(send, {
        status: 'not-available',
        version: info?.version ?? app.getVersion(),
        percent: 0,
        message: 'Você já está na versão mais recente.',
      }));
    autoUpdater.on('download-progress', (p) =>
      emit(send, {
        status: 'downloading',
        percent: Math.max(0, Math.min(100, Number(p?.percent) || 0)),
        message: `Baixando atualização... ${Math.round(Number(p?.percent) || 0)}%`,
      }));
    autoUpdater.on('update-downloaded', (info) =>
      emit(send, {
        status: 'downloaded',
        version: info?.version ?? null,
        percent: 100,
        message: `Atualização ${info?.version ?? ''} pronta para instalar.`,
      }));
    autoUpdater.on('error', (err) =>
      emit(send, { status: 'error', message: err?.message || String(err) }));

    registerIpc(send, autoUpdater);

    const check = () => {
      state.checkedAt = Date.now();
      autoUpdater.checkForUpdates().catch((err) => {
        emit(send, { status: 'error', message: err?.message || String(err) });
      });
    };
    setTimeout(check, 5000);
    setInterval(check, 4 * 60 * 60 * 1000);
  } catch (err) {
    // Never block app startup because of updater.
    Object.assign(state, { status: 'error', message: err?.message || String(err) });
    try { registerIpc(send, null); } catch { /* ignore */ }
    console.error('[updater] init failed', err);
  }
};

const registerIpc = (send, autoUpdater) => {
  if (wired) return;
  wired = true;
  ipcMain.handle('update:status', () => ({ ...state }));
  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged || !autoUpdater) return { ...state };
    try {
      emit(send, { status: 'checking', message: 'Verificando atualizações...' });
      await autoUpdater.checkForUpdates();
      return { ...state };
    } catch (err) {
      emit(send, { status: 'error', message: err?.message || String(err) });
      return { ...state };
    }
  });
  ipcMain.handle('update:download', async () => {
    if (!app.isPackaged || !autoUpdater) return { ...state };
    try {
      await autoUpdater.downloadUpdate();
      return { ...state };
    } catch (err) {
      emit(send, { status: 'error', message: err?.message || String(err) });
      return { ...state };
    }
  });
  ipcMain.handle('update:install', () => {
    if (!app.isPackaged || !autoUpdater) return false;
    if (state.status !== 'downloaded') return false;
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return true;
  });
};
