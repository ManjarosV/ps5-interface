import { invokeMain } from '../../core/api.js';
import { runCommand } from '../../core/commands.js';
import { getState } from '../../core/store.js';
import { ICONS } from '../../ui/icons.js';
import { openMenu } from '../../ui/modal.js';
import { openPowerMenu } from './power-menu.js';

export const openControlCenter = async () => {
  const isConsole = Boolean(getState().consoleMode);
  const choice = await openMenu({
    className: 'control-center',
    title: 'Centro de Controle',
    sub: isConsole ? 'Modo console · o Windows fica em segundo plano' : 'Atalhos rápidos do sistema',
    items: [
      { label: 'Início', icon: ICONS.gamepad, value: 'home' },
      { label: 'Mídia', icon: ICONS.play, value: 'media' },
      { label: 'Biblioteca', icon: ICONS.grid, value: 'library' },
      { label: 'Coleções', icon: ICONS.library, value: 'collections' },
      { label: 'Troféus', icon: ICONS.trophy, value: 'trophies' },
      { label: 'Buscar', icon: ICONS.search, value: 'search' },
      { label: 'Configurações', icon: ICONS.gear, value: 'settings' },
      { label: 'Buscar jogos novamente', icon: ICONS.refresh, value: 'rescan' },
      { label: 'Alternar tela cheia', icon: ICONS.expand, value: 'fs' },
      {
        label: isConsole ? 'Desligar console' : 'Energia / Sair',
        icon: ICONS.power,
        value: 'power',
      },
    ],
  });

  if (choice === 'power') openPowerMenu();
  else if (choice === 'rescan') runCommand('rescanLibrary');
  else if (choice === 'fs') invokeMain('window:fullscreen');
  else if (choice === 'search') runCommand('openLibrarySearch');
  else if (choice === 'settings') runCommand('openSettings');
  else if (choice) runCommand('setView', choice);
};
