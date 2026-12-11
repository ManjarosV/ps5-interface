import { bootOrchestrator } from '../boot/boot-orchestrator.js';
import { invokeMain, listenToMain } from '../core/api.js';
import { runCommand } from '../core/commands.js';
import { getState, updateState } from '../core/store.js';
import { blackoutConsoleTransition } from '../ui/console-transition.js';
import { isModalOpen } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { createUpdateBanner } from '../ui/update-banner.js';
import { handleGameState, showResumeCover } from '../views/game/game-session.js';
import { createPcCover } from '../views/pc-games/pc-cover.js';
import { setGames, updateGameArt } from '../views/shell/library-data.js';

const CONNECTION_NAMES = { usb: 'USB', bt: 'Bluetooth' };

export const formatPadToastText = (pad) => {
  const slotText = pad.slot >= 0 ? `Jogador ${pad.slot + 1}` : 'Sem slot livre';
  return [pad.name, CONNECTION_NAMES[pad.conn], slotText].filter(Boolean).join(' · ');
};

const handleCoverUpdate = (art) => {
  if (!updateGameArt(art)) return;
  runCommand('updateHomeArt', art.id);
  runCommand('updateLibraryArt', art.id);
  runCommand('updateCollectionsArt', art.id);
};

const handlePadConnection = (pad) => {
  const { xinput } = getState();
  updateState({ xinput: { ...xinput, count: pad.count } });
  showToast(
    pad.connected ? 'Controle conectado' : 'Controle desconectado',
    formatPadToastText(pad),
    {
      kind: pad.connected ? 'padOn' : 'padOff',
      ms: 2600,
    },
  );
  if (pad.connected && !getState().isGameRunning) runCommand('setPadType', pad.type);
};

const handlePadsChanged = (pads) => {
  updateState({ pads });
  const state = getState();
  if (state.view === 'settings' && runCommand('getSettingsPage') === 'controls' && !isModalOpen()) {
    runCommand('renderSettings');
  }
};

let updateBanner;

export const bindMainEvents = (handleButton) => {
  updateBanner = updateBanner || createUpdateBanner({ invokeMain });
  listenToMain('input', ({ button, repeat }) => handleButton(button, repeat));
  listenToMain('library', (games) => setGames(games));
  listenToMain('game:state', (gameState) => {
    if (gameState?.running) bootOrchestrator.markInGame();
    else bootOrchestrator.markGameExited();
    handleGameState(gameState);
  });
  listenToMain('game:overlay', ({ open }) => {
    if (open) bootOrchestrator.openControlCenter();
    else {
      bootOrchestrator.resumeFromOverlay({ notifyMain: false });
      showResumeCover();
    }
  });
  listenToMain('game:handoff-black', blackoutConsoleTransition);
  listenToMain('rest:ended', () => {
    document.body.classList.remove('shutting-down');
    document.getElementById('console-shutdown')?.classList.remove('show');
  });
  listenToMain('game:ps-long', () => bootOrchestrator.handlePsLong());
  listenToMain('cover', handleCoverUpdate);
  listenToMain('pcgames:discovered', (added) => {
    if (!added?.length) return;
    showToast(
      'Jogos de PC encontrados',
      `${added.length} ${added.length === 1 ? 'jogo adicionado' : 'jogos adicionados'}. Ícones e wallpapers importados.`,
      { kind: 'library' },
    );
    for (const game of added) void createPcCover(game.id);
  });
  listenToMain('console:enabled', () => {
    updateState({ consoleMode: true });
    showToast(
      'Modo console ativado',
      'Para voltar ao Windows, abra o centro de controle e desligue o console.',
      { kind: 'info' },
    );
  });
  listenToMain('console:closeBlocked', () => {
    showToast(
      'Modo console',
      'Use “Desligar console” no botão de energia para retornar ao Windows.',
      { kind: 'info' },
    );
  });
  listenToMain('covers:progress', (progress) => {
    updateState({ coverProgress: progress });
    if (getState().view === 'settings') runCommand('updateSettingsCoverProgress');
  });
  listenToMain('pad', handlePadConnection);
  listenToMain('pads:changed', handlePadsChanged);
  listenToMain('pads:active', (padType) => runCommand('setPadType', padType));
  listenToMain('pads:state', (padState) => runCommand('handlePadState', padState));
  listenToMain('update:status', (payload) => updateBanner?.handle(payload));
  // check once on boot (main also checks, but this guarantees renderer gets current state)
  invokeMain('update:status').then((s) => updateBanner?.handle(s)).catch(() => {});
};
