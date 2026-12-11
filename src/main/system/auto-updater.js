import electronUpdater from 'electron-updater';
import { app, ipcMain } from 'electron';

const { autoUpdater } = electronUpdater;

const state = {
  status: 'idle', // idle|checking|available|downloading|downloaded|not-available|error
  version: null,
  percent: 0,
  message: '',
};

const emit = (send, patch) => {
  Object.assign(state, patch);
  send('update:status', { ...state });
};

export const initAutoUpdater = ({ sendToRenderer }) => {
  // auto-update only makes sense for packaged builds
  if (!app.isPackaged) {
    emit(sendToRenderer, { status: 'dev', message: 'Auto-update desativado em dev.' });
    registerIpc(sendToRenderer);
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => emit(sendToRenderer, { status: 'checking', message: 'Verificando atualização...' }));
  autoUpdater.on('update-available', (info) => emit(sendToRenderer, { status: 'available', version: info?.version ?? null, percent: 0, message: `Atualização ${info?.version ?? ''} disponível.` }));
  autoUpdater.on('update-not-available', (info) => emit(sendToRenderer, { status: 'not-available', version: info?.version ?? app.getVersion(), percent: 0, message: 'Você já está na versão mais recente.' }));
  autoUpdater.on('download-progress', (p) => emit(sendToRenderer, { status: 'downloading', percent: Math.max(0, Math.min(100, Number(p?.percent) || 0)), message: `Baixando atualização... ${Math.round(Number(p?.percent) || 0)}%` }));
  autoUpdater.on('update-downloaded', (info) => emit(sendToRenderer, { status: 'downloaded', version: info?.version ?? null, percent: 100, message: `Atualização ${info?.version ?? ''} pronta. Reinicie para instalar.` }));
  autoUpdater.on('error', (err) => emit(sendToRenderer, { status: 'error', message: err?.message || String(err) }));

  registerIpc(sendToRenderer);

  // delay check so window/network settle
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      emit(sendToRenderer, { status: 'error', message: err?.message || String(err) });
    });
  }, 8000);
};

const registerIpc = (sendToRenderer) => {
  ipcMain.handle('update:status', () => ({ ...state }));
  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) return { ...state, status: 'dev' };
    try {
      emit(sendToRenderer, { status: 'checking', message: 'Verificando atualização...' });
      await autoUpdater.checkForUpdates();
      return { ...state };
    } catch (err) {
      emit(sendToRenderer, { status: 'error', message: err?.message || String(err) });
      return { ...state };
    }
  });
  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return false;
    if (state.status !== 'downloaded') return false;
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return true;
  });
};
