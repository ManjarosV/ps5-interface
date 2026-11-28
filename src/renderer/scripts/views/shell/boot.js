import { invokeMain } from '../../core/api.js';
import { runCommand } from '../../core/commands.js';
import { queryOne } from '../../core/dom.js';
import { saveConfig } from '../../core/persistence.js';
import { resolveParticleLevel } from '../../core/selectors.js';
import { getState } from '../../core/store.js';
import { renderSystemGlyph } from '../../ui/glyphs.js';
import { ICONS } from '../../ui/icons.js';
import { openMenu } from '../../ui/modal.js';
import { startWelcomeParticles, stopWelcomeParticles } from '../../ui/particles.js';
import { bootOrchestrator } from '../../boot/boot-orchestrator.js';

const pluralize = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

export const buildSetupSummary = ({ missingDirs, missingEmulators }) => {
  const parts = [];
  if (missingDirs.length) parts.push(pluralize(missingDirs.length, 'pasta', 'pastas'));
  if (missingEmulators.length) {
    const names = missingEmulators.map((emulator) => emulator.name).join(', ');
    parts.push(`${pluralize(missingEmulators.length, 'emulador', 'emuladores')} (${names})`);
  }
  return parts.join(' e ');
};

const buildSetupItems = ({ missingDirs, missingEmulators }) => [
  ...(missingDirs.length
    ? [{ label: 'Criar estrutura de pastas', icon: ICONS.folder, value: 'dirs' }]
    : []),
  ...(missingEmulators.length
    ? [{ label: 'Criar pastas e baixar emuladores', icon: ICONS.plus, value: 'all' }]
    : []),
  { label: 'Ver detalhes em Configurações', icon: ICONS.gear, value: 'settings' },
  { label: 'Agora não', icon: ICONS.clock, value: 'later' },
  { label: 'Não perguntar novamente', icon: ICONS.exit, value: 'never' },
];

const runSetupChoice = async (choice) => {
  if (choice === 'dirs') {
    await runCommand('createFolderStructure');
  } else if (choice === 'all') {
    await runCommand('openSettings', 'setup');
    await runCommand('createFolderStructure');
    await runCommand('installMissingEmulators');
    if (getState().games.length === 0) runCommand('rescanLibrary');
  } else if (choice === 'settings') {
    runCommand('openSettings', 'setup');
  } else if (choice === 'never') {
    saveConfig({ ...getState().config, setupDismissed: true });
  }
};

export const checkSetup = async () => {
  if (getState().config.setupDismissed) return;
  const status = await invokeMain('setup:status');
  const missingDirs = status.dirs.filter((dir) => !dir.exists);
  const missingEmulators = status.emulators.filter(
    (emulator) => !emulator.installed && emulator.downloadable,
  );
  if (!missingDirs.length && !missingEmulators.length) return;
  const choice = await openMenu({
    title: 'Preparar o PS5 Interface',
    sub: `Faltam ${buildSetupSummary({ missingDirs, missingEmulators })} em ${status.base}. O PS5 Interface pode criar a mesma estrutura de bios, cores, roms, saves e screenshots.`,
    items: buildSetupItems({ missingDirs, missingEmulators }),
  });
  await runSetupChoice(choice);
};

export const dismissWelcome = () => bootOrchestrator.dismissWelcome();

export const runBootSequence = async () => {
  bootOrchestrator.setHandlers({
    onLibraryReady: () => {
      stopWelcomeParticles();
      void checkSetup();
    },
    onWelcomeReady: () => {
      const press = queryOne('.welcome-press');
      if (press) {
        press.innerHTML = `Clique, pressione qualquer tecla ou use o botão de sistema ${renderSystemGlyph()} para continuar`;
      }
      startWelcomeParticles(resolveParticleLevel(getState().config));
    },
  });
  await bootOrchestrator.start();
};
