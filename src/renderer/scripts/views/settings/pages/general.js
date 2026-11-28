import { invokeMain } from '../../../core/api.js';
import { runCommand } from '../../../core/commands.js';
import { escapeHtml, queryOne } from '../../../core/dom.js';
import { getState } from '../../../core/store.js';
import { ICONS } from '../../../ui/icons.js';
import { closeModal, openModal } from '../../../ui/modal.js';
import { playBeep, playSound } from '../../../ui/sound.js';
import { showToast } from '../../../ui/toast.js';

const CUSTOM_AVATAR_PREFIX = 'custom:';
const CUSTOM_AVATAR_OPTION = '__custom';
const DEFAULT_PROFILE_NAME = 'Jogador';
const DEFAULT_BASE_DIR = '..';
const VOLUME_STEPS = 11;

const readProfileInitial = (config) => (config.profileName || 'J').charAt(0).toUpperCase();

const describeAvatar = (avatar) => {
  if (!avatar) return 'Inicial do nome';
  return avatar.startsWith(CUSTOM_AVATAR_PREFIX) ? 'Imagem personalizada' : 'Alterar';
};

const describeAvatarOption = (option) => {
  if (option.classList.contains('current')) return 'Avatar atual';
  if (option.dataset.v === CUSTOM_AVATAR_OPTION) return 'Escolher uma imagem do computador';
  if (option.dataset.v === '') return 'Usar a inicial do nome';
  return 'Pressione para usar este avatar';
};

const renderAvatarPicker = ({ base, items, currentAvatar, initial }) => {
  const renderOption = (value, inner, extraClass = '') =>
    `<button class="avatar-opt focusable${extraClass}${value === currentAvatar ? ' current' : ''}" data-group="av" data-v="${escapeHtml(value)}">${inner}</button>`;
  const customClass = ` custom${currentAvatar.startsWith(CUSTOM_AVATAR_PREFIX) ? ' current' : ''}`;
  return (
    `<div class="avatar-head"><div class="avatar-preview"></div><div><h3>Escolha seu avatar</h3>` +
    `<div class="sub">${items.length} avatares em launcher\\assets\\avatars — adicione imagens nessa pasta para ter mais opções.</div>` +
    `<div class="avatar-state"></div></div></div>` +
    `<div class="avatar-grid">` +
    items
      .map((fileName) =>
        renderOption(
          fileName,
          `<img src="${escapeHtml(base + encodeURIComponent(fileName))}" alt="" loading="lazy" decoding="async" draggable="false">`,
        ),
      )
      .join('') +
    renderOption(CUSTOM_AVATAR_OPTION, ICONS.image, customClass) +
    renderOption('', `<span style="font-size:34px;font-weight:600">${initial}</span>`, ' custom') +
    `</div>`
  );
};

const pickAvatar = async (context) => {
  const draft = context.getDraft();
  const { base, items } = await invokeMain('avatars:list');
  const html = renderAvatarPicker({
    base,
    items,
    currentAvatar: draft.avatar || '',
    initial: escapeHtml((draft.profileName || 'J').trim().charAt(0).toUpperCase()),
  });
  const choice = await openModal({
    className: 'avatars',
    html,
    initial: '.avatar-opt.current',
    onMount: (box) => {
      box.addEventListener('click', (event) => {
        const option = event.target.closest('.avatar-opt');
        if (!option) return;
        playSound('select');
        closeModal(option.dataset.v);
      });
      box.addEventListener('navfocus', (event) => {
        const option = event.target.closest('.avatar-opt');
        if (!option) return;
        queryOne('.avatar-preview', box).innerHTML = option.innerHTML;
        queryOne('.avatar-state', box).textContent = describeAvatarOption(option);
      });
    },
  });
  if (choice === null) return;
  const avatar = choice === CUSTOM_AVATAR_OPTION ? await invokeMain('avatar:pickCustom') : choice;
  if (avatar === null) return;
  context.getDraft().avatar = avatar;
  context.commitDraft();
  context.saveSoon();
  await runCommand('applyProfile');
  context.render();
  showToast('Avatar atualizado', '', { kind: 'avatar', ms: 2000 });
};

export const buildGeneralRows = (context) => {
  const config = context.getDraft();
  const { avatarUrl, paths } = getState();
  return [
    { type: 'title', label: 'Geral' },
    {
      type: 'text',
      label: 'Nome do perfil',
      desc: 'Exibido na tela de boas-vindas.',
      get: () => config.profileName,
      set: (value) => {
        config.profileName = value || DEFAULT_PROFILE_NAME;
      },
      after: () => runCommand('applyProfile'),
    },
    {
      type: 'button',
      label: 'Avatar',
      desc: 'Escolha entre os avatares incluídos ou use uma imagem sua.',
      leadHtml: `<span class="avatar-thumb">${avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="">` : escapeHtml(readProfileInitial(config))}</span>`,
      right: describeAvatar(config.avatar),
      run: () => pickAvatar(context),
    },
    {
      type: 'toggle',
      label: 'Tela cheia',
      desc: 'Também pode ser alternado com F11.',
      get: () => config.fullscreen,
      set: (value) => {
        config.fullscreen = value;
      },
    },
    {
      type: 'toggle',
      label: 'Tela de boas-vindas',
      desc: 'Mostra o perfil ao abrir o launcher.',
      get: () => config.showWelcome,
      set: (value) => {
        config.showWelcome = value;
      },
    },
    {
      type: 'select',
      label: 'Duração da inicialização',
      desc: 'Entre 1,5 e 3 segundos. Pode ser pulada após o estado mínimo.',
      options: [
        { v: 1500, l: 'Curta (1,5 s)' },
        { v: 1800, l: 'Padrão (1,8 s)' },
        { v: 2400, l: 'Longa (2,4 s)' },
        { v: 3000, l: 'Mais longa (3,0 s)' },
      ],
      get: () => config.bootDurationMs ?? 1800,
      set: (value) => {
        config.bootDurationMs = Number(value);
      },
    },
    {
      type: 'select',
      label: 'Segurar botão de sistema',
      desc: 'Tempo para abrir o menu de energia em vez do centro de controle.',
      options: [
        { v: 450, l: 'Rápido (450 ms)' },
        { v: 620, l: 'Padrão (620 ms)' },
        { v: 900, l: 'Demorado (900 ms)' },
      ],
      get: () => config.psLongPressMs ?? 620,
      set: (value) => {
        config.psLongPressMs = Number(value);
      },
    },
    {
      type: 'select',
      label: 'Mostrar preparação de gráficos',
      desc: 'Só aparece quando o trabalho real passa deste tempo.',
      options: [
        { v: 500, l: 'Cedo (0,5 s)' },
        { v: 900, l: 'Padrão (0,9 s)' },
        { v: 1500, l: 'Tarde (1,5 s)' },
      ],
      get: () => config.preparationProgressDelayMs ?? 900,
      set: (value) => {
        config.preparationProgressDelayMs = Number(value);
      },
    },
    {
      type: 'select',
      label: 'Tempo mínimo de preparação',
      desc: 'Tempo reservado para os recursos internos/shaders assentarem antes da sessão.',
      options: [
        { v: 0, l: 'Sem mínimo (rápido)' },
        { v: 800, l: 'Curto (0,8 s)' },
        { v: 1200, l: 'Padrão (1,2 s)' },
        { v: 2000, l: 'Longo (2,0 s)' },
        { v: 3000, l: 'Mais longo (3,0 s)' },
      ],
      get: () => config.preparationMinMs ?? 1200,
      set: (value) => {
        config.preparationMinMs = Number(value);
      },
    },
    {
      type: 'button',
      label: 'Rever introdução de primeira execução',
      desc: 'Reproduz a animação de configuração uma vez e volta à sessão atual.',
      right: 'Rever',
      run: () => {
        runCommand('replayFirstRunIntro');
        showToast('Introdução iniciada', '', { kind: 'info', ms: 1800 });
      },
    },
    {
      type: 'toggle',
      label: 'Ocultar launcher durante o jogo',
      desc: 'Desativado, o launcher apenas minimiza.',
      get: () => config.hideOnLaunch,
      set: (value) => {
        config.hideOnLaunch = value;
      },
    },
    {
      type: 'link',
      label: 'Aparência',
      desc: 'Tema, animações, imagem de fundo, miniaturas e ícones dos botões.',
      go: 'appearance',
    },
    { type: 'section', label: 'Som' },
    {
      type: 'toggle',
      label: 'Sons da interface',
      get: () => config.sounds,
      set: (value) => {
        config.sounds = value;
      },
    },
    {
      type: 'select',
      label: 'Volume',
      options: Array.from({ length: VOLUME_STEPS }, (_, index) => ({
        v: index * 10,
        l: `${index * 10}%`,
      })),
      get: () => config.volume,
      set: (value) => {
        config.volume = value;
      },
      after: () => playSound('select'),
    },
    {
      type: 'select',
      label: 'Volume do bipe',
      desc: 'Bipe de energia. Em 0% fica mudo.',
      options: Array.from({ length: VOLUME_STEPS }, (_, index) => ({
        v: index * 10,
        l: `${index * 10}%`,
      })),
      get: () => config.beepVolume ?? config.volume,
      set: (value) => {
        config.beepVolume = value;
      },
      after: () => playBeep(),
    },
    { type: 'section', label: 'Pastas' },
    {
      type: 'path',
      kind: 'folder',
      relativeTo: 'root',
      label: 'Pasta base',
      desc: `Caminhos relativos partem daqui. Padrão ".." (pasta acima do launcher). Atual: ${paths.base}`,
      get: () => config.baseDir,
      set: (value) => {
        config.baseDir = value || DEFAULT_BASE_DIR;
      },
      systems: true,
      noCheck: true,
    },
  ];
};
