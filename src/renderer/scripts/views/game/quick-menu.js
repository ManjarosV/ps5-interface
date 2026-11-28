import { invokeMain } from '../../core/api.js';
import { escapeHtml } from '../../core/dom.js';
import { focusElement } from '../../navigation/spatial-navigation.js';
import { ICONS } from '../../ui/icons.js';
import { closeModal, openModal } from '../../ui/modal.js';
import { showToast } from '../../ui/toast.js';
import { renderGlyph } from '../../ui/glyphs.js';
import { formatComboId } from '../../core/selectors.js';

const CONNECTION_LABELS = { usb: 'USB', bt: 'Bluetooth', xinput: 'XInput' };
const TYPE_LABELS = {
  dualsense: 'DualSense',
  ds4: 'DualShock 4',
  xbox: 'Xbox',
};

const batteryIcon = (battery) => {
  const percent = battery ? battery.percent : null;
  const level = percent === null ? 0 : Math.round((percent / 100) * 4);
  const color = percent === null ? '#666' : percent <= 20 ? '#ff5d6c' : '#a06bff';
  const cells = [0, 1, 2, 3]
    .map((index) => `<rect x="${2 + index * 5}" y="3" width="3.4" height="10" rx="1" fill="${index < level ? color : 'rgba(255,255,255,.18)'}"/>`)
    .join('');
  return (
    `<svg class="qm-battery" viewBox="0 0 24 16" aria-label="${percent === null ? 'Bateria indisponível' : `${percent}%`}">` +
    `<rect x="1" y="2" width="19" height="12" rx="3" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="1.5"/>` +
    `<rect x="21" y="5.5" width="2" height="5" rx="1" fill="rgba(255,255,255,.45)"/>${cells}</svg>`
  );
};

const padName = (pad) => TYPE_LABELS[pad?.type] || pad?.name || 'Controle';

const renderPadCard = (slot, pad) => {
  const isEmpty = !pad || pad.empty || !pad.connected;
  const battery = pad?.battery;
  const connection = CONNECTION_LABELS[pad?.conn] || '';
  return (
    `<button class="qm-pad focusable${isEmpty ? ' empty' : ''}" data-group="qm" data-slot="${slot}">` +
    `<span class="qm-pad-num">P${slot + 1}</span>` +
    `<span class="qm-pad-main"><b>${escapeHtml(isEmpty ? 'Vago' : padName(pad))}</b>` +
    `<small>${escapeHtml(isEmpty ? 'Selecione para atribuir' : connection || 'Conectado')}</small></span>` +
    (isEmpty ? '<span class="qm-pad-battery"></span>' : batteryIcon(battery)) +
    (battery ? `<span class="qm-pad-pct">${battery.percent}%${battery.charging ? ' ⚡' : ''}</span>` : '<span class="qm-pad-pct"></span>') +
    `</button>`
  );
};

const renderPads = (pads) => {
  const available = [...pads.slots, ...pads.unassigned];
  return [0, 1, 2, 3].map((slot) => renderPadCard(slot, available.find((pad) => pad.slot === slot))).join('');
};

export const openQuickMenu = async ({ game, emulator }) => {
  const state = (await invokeMain('pads:list')) || { slots: [], unassigned: [] };
  const combo = formatComboId((await invokeMain('config:get')).homeCombo);
  const art = game?.cover
    ? `<img src="${escapeHtml(game.cover)}" alt="">`
    : `<span>${ICONS.gamepad}</span>`;

  const choice = await openModal({
    className: 'quick-menu',
    initial: '[data-v="resume"]',
    hints: [
      ['a', 'Selecionar'],
      ['b', 'Retomar'],
    ],
    html:
      `<div class="qm-head">${art}<div class="qm-head-text">` +
      `<div class="qm-k">Em jogo</div><h3>${escapeHtml(game?.title || 'Jogo em execução')}</h3>` +
      `<div class="sub">${escapeHtml(emulator?.name || '')}</div></div></div>` +
      `<div class="qm-section">Controles <small>Selecione um jogador para trocar de controle</small></div>` +
      `<div class="qm-pads">${renderPads(state)}</div>` +
      `<div class="qm-actions">` +
      `<button class="menu-item focusable" data-group="qm" data-v="resume"><span class="ico">${ICONS.play}</span><span>Retomar jogo</span><span class="r">${renderGlyph(combo)}</span></button>` +
      `<button class="menu-item focusable" data-group="qm" data-v="kill"><span class="ico">${ICONS.power}</span><span>Fechar jogo</span></button>` +
      `</div>`,
    onMount: (box) => {
      box.addEventListener('click', async (event) => {
        const card = event.target.closest('[data-slot]');
        const action = event.target.closest('[data-v]');
        if (card) {
          const slot = Number(card.dataset.slot);
          const pads = (await invokeMain('pads:list')) || { slots: [], unassigned: [] };
          const available = [...pads.slots, ...pads.unassigned].filter(
            (pad) => !pad.empty && pad.connected,
          );
          if (!available.length) {
            showToast('Nenhum controle conectado', 'Conecte um controle para atribuir.', {
              kind: 'padOff',
            });
            return;
          }
          const current = available.find((pad) => pad.slot === slot)?.key;
          const index = available.findIndex((pad) => pad.key === current);
          const next = available[(index + 1) % available.length];
          await invokeMain('pads:assign', slot, next.key);
          const updated = (await invokeMain('pads:list')) || { slots: [], unassigned: [] };
          box.querySelector('.qm-pads').innerHTML = renderPads(updated);
          focusElement(box.querySelector(`[data-slot="${slot}"]`), { silent: true, noScroll: true });
          showToast('Controle atribuído', `${padName(next)} → Jogador ${slot + 1}`, {
            kind: 'padOn',
            ms: 1800,
          });
          return;
        }
        if (action) closeModal(action.dataset.v);
      });
    },
  });
  return choice;
};
