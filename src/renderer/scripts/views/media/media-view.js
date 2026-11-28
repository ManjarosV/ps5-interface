import { invokeMain } from '../../core/api.js';
import { registerCommands } from '../../core/commands.js';
import { escapeHtml, queryOne } from '../../core/dom.js';
import { ICONS, renderSvgIcon } from '../../ui/icons.js';
import { playSound } from '../../ui/sound.js';

const MUSIC_ICON = renderSvgIcon(
  '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
);

const MEDIA_TYPES = [
  {
    id: 'video',
    label: 'Vídeos',
    description: 'Filmes, séries e clipes',
    icon: ICONS.play,
    filters: [
      {
        name: 'Arquivos de vídeo',
        extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'ts'],
      },
    ],
  },
  {
    id: 'audio',
    label: 'Música',
    description: 'Playlists e áudio',
    icon: MUSIC_ICON,
    filters: [
      {
        name: 'Arquivos de áudio',
        extensions: ['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'wma'],
      },
    ],
  },
  {
    id: 'image',
    label: 'Imagens',
    description: 'Fotos e capturas',
    icon: ICONS.image,
    filters: [
      {
        name: 'Arquivos de imagem',
        extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'],
      },
    ],
  },
];

const RECENT_LIMIT = 4;
let recentPaths = [];

const baseName = (filePath) => String(filePath).split(/[\\/]/).pop() || filePath;

const renderRecent = () => {
  const container = queryOne('#media-recent');
  if (!recentPaths.length) {
    container.innerHTML =
      '<h3>Recentes</h3><div class="media-empty">Nenhum arquivo aberto nesta sessão.</div>';
    return;
  }
  container.innerHTML =
    '<h3>Recentes</h3>' +
    recentPaths
      .map(
        (filePath, index) =>
          `<button class="media-item focusable" data-group="mediarecent" data-i="${index}" title="${escapeHtml(filePath)}">` +
          `<span class="ico">${ICONS.history}</span><span>${escapeHtml(baseName(filePath))}</span></button>`,
      )
      .join('');
};

const openPath = async (filePath) => {
  if (!filePath) return;
  recentPaths = [filePath, ...recentPaths.filter((item) => item !== filePath)].slice(0, RECENT_LIMIT);
  renderRecent();
  await invokeMain('path:open', filePath, false);
};

const openMediaPicker = async (type) => {
  const picked = await invokeMain('dialog:pick', {
    kind: 'file',
    title: `Abrir ${type.label.toLowerCase()}`,
    filters: type.filters,
  });
  if (!picked) return;
  await openPath(picked);
};

export const initMediaView = () => {
  queryOne('#media-grid').innerHTML = MEDIA_TYPES.map(
    (type, index) =>
      `<button class="media-tile focusable" data-group="media" data-i="${index}">` +
      `<span class="ico">${type.icon}</span><span><b>${type.label}</b><br><small>${type.description}</small></span>` +
      `</button>`,
  ).join('');
  renderRecent();

  queryOne('#media-grid').addEventListener('click', (event) => {
    const button = event.target.closest('.media-tile');
    if (!button) return;
    playSound('select');
    openMediaPicker(MEDIA_TYPES[Number(button.dataset.i)]);
  });
  queryOne('#media-recent').addEventListener('click', (event) => {
    const button = event.target.closest('.media-item');
    if (!button) return;
    playSound('select');
    openPath(recentPaths[Number(button.dataset.i)]);
  });

  registerCommands({ openMediaPicker });
};
