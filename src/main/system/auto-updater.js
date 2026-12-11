import { app, ipcMain } from 'electron';

const state = {
  status: 'idle', // idle|checking|available|downloading|downloaded|not-available|error|dev|disabled
  version: null,
  percent: 0,
  message: '',
  notes: '',
};

const emit = (send, patch) => {
  Object.assign(state, patch);
  try { send('update:status', { ...state }); } catch {}
};

let wired = false;
let updater = null;

const getUpdater = async () => {
  if (updater) return updater;
  const mod = await import('electron-updater');
  updater = mod?.autoUpdater ?? mod?.default?.autoUpdater ?? mod?.default ?? null;
  return updater;
};

export const initAutoUpdater = ({ sendToRenderer }) => {
  const send = typeof sendToRenderer === 'function' ? sendToRenderer : () => {};

  try {
    if (!app.isPackaged) {
      Object.assign(state, { status: 'dev', message: 'Auto-update desativado em dev.' });
      registerIpc(send);
      return;
    }

    registerIpc(send);

    // Defer load+check so the packaged app window paints without jank.
    setTimeout(async () => {
      try {
        const autoUpdater = await getUpdater();
        if (!autoUpdater || typeof autoUpdater.checkForUpdates !== 'function') {
          emit(send, { status: 'disabled', message: 'Auto-update indisponível neste build.' });
          return;
        }
        autoUpdater.autoDownload = false; // user chooses to download
        autoUpdater.autoInstallOnAppQuit = true;
        autoUpdater.allowPrerelease = false;
        autoUpdater.allowDowngrade = false;

        if (!wired) {
          wired = true;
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
            emit(send, { status: 'not-available', version: info?.version ?? app.getVersion(), percent: 0, message: 'Você já está na versão mais recente.' }));
          autoUpdater.on('download-progress', (p) =>
            emit(send, { status: 'downloading', percent: Math.max(0, Math.min(100, Number(p?.percent) || 0)), message: `Baixando atualização... ${Math.round(Number(p?.percent) || 0)}%` }));
          autoUpdater.on('update-downloaded', (info) =>
            emit(send, { status: 'downloaded', version: info?.version ?? null, percent: 100, message: `Atualização ${info?.version ?? ''} pronta. Reinicie para instalar.` }));
          autoUpdater.on('error', (err) =>
            emit(send, { status: 'error', message: err?.message || String(err) }));
        }

        await autoUpdater.checkForUpdates();
      } catch (err) {
        console.error('[auto-updater] check failed', err);
        emit(send, { status: 'error', message: err?.message || String(err) });
      }
    }, 8000);
  } catch (err) {
    console.error('[auto-updater] fatal init error', err);
    Object.assign(state, { status: 'disabled', message: 'Auto-update indisponível.' });
    try { registerIpc(send); } catch {}
  }
};

const registerIpc = (send) => {
  if (registerIpc.done) return;
  registerIpc.done = true;

  ipcMain.handle('update:status', () => ({ ...state }));

  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) return { ...state, status: 'dev' };
    try {
      const autoUpdater = await getUpdater();
      if (!autoUpdater || typeof autoUpdater.checkForUpdates !== 'function') return { ...state };
      emit(send, { status: 'checking', message: 'Verificando atualizações...' });
      await autoUpdater.checkForUpdates();
      return { ...state };
    } catch (err) {
      emit(send, { status: 'error', message: err?.message || String(err) });
      return { ...state };
    }
  });

  ipcMain.handle('update:download', async () => {
    if (!app.isPackaged) return { ...state, status: 'dev' };
    try {
      const autoUpdater = await getUpdater();
      if (!autoUpdater || typeof autoUpdater.downloadUpdate !== 'function') return { ...state };
      emit(send, { status: 'downloading', percent: state.percent || 0, message: 'Baixando atualização...' });
      await autoUpdater.downloadUpdate();
      return { ...state };
    } catch (err) {
      emit(send, { status: 'error', message: err?.message || String(err) });
      return { ...state };
    }
  });

  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return false;
    const autoUpdater = updater;
    if (!autoUpdater || typeof autoUpdater.quitAndInstall !== 'function') return false;
    if (state.status !== 'downloaded') return false;
    setImmediate(() => {
      try { autoUpdater.quitAndInstall(false, true); } catch (err) { console.error('[auto-updater] install failed', err); }
    });
    return true;
  });
};
