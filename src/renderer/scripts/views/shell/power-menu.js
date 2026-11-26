import { invokeMain } from '../../core/api.js';
import { runCommand } from '../../core/commands.js';
import { getState } from '../../core/store.js';
import { startConsoleShutdown } from '../../ui/console-shutdown.js';
import { ICONS } from '../../ui/icons.js';
import { openMenu } from '../../ui/modal.js';
import { playSound, stopAmbient } from '../../ui/sound.js';

/* No confirmation, no spinner, no text: Switch Off cue, drop the control center on the
   same frame, cut to black, then let the canvas ramp drive the power-off. */
const runShutdownSequence = (ipcChannel) => {
  document.body.classList.add('shutting-down');
  document.getElementById('control-center-overlay')?.classList.add('hidden');
  playSound('powerOff');
  stopAmbient(1);
  document.getElementById('console-shutdown')?.classList.add('show');
  startConsoleShutdown({
    canvas: document.getElementById('console-shutdown-canvas'),
    onComplete: () => invokeMain(ipcChannel),
  });
};

export const quitApp = () => runShutdownSequence('app:quit');

export const shutdownPs5 = () => runShutdownSequence('app:shutdown-pc');

export const openPowerMenu = async () => {
  const isConsole = Boolean(getState().consoleMode);
  const choice = await openMenu({
    title: 'Energia',
    items: isConsole
      ? [
          { label: 'Desligar tudo (console + PC)', icon: ICONS.power, value: 'off' },
          { label: 'Desligar apenas o emulador', icon: ICONS.exit, value: 'quit' },
        ]
      : [
          { label: 'Sair do launcher', icon: ICONS.exit, value: 'quit' },
          { label: 'Buscar jogos novamente', icon: ICONS.refresh, value: 'rescan' },
          { label: 'Alternar tela cheia', icon: ICONS.expand, value: 'fs' },
        ],
  });
  if (choice === 'off') shutdownPs5();
  else if (choice === 'quit') quitApp();
  else if (choice === 'rescan') runCommand('rescanLibrary');
  else if (choice === 'fs') invokeMain('window:fullscreen');
};
