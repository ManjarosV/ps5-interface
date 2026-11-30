import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGameOverlay } from '../../src/main/window/game-overlay.js';

const setup = ({ running = true } = {}) => {
  const calls = [];
  const overlay = createGameOverlay({
    showWindow: () => calls.push('show'),
    hideWindow: () => calls.push('hide'),
    onShow: () => calls.push('onShow'),
    onResume: () => calls.push('onResume'),
    sendToRenderer: (_channel, payload) => calls.push(['renderer', payload]),
    isGameRunning: () => running,
  });
  return { calls, overlay };
};

describe('createGameOverlay', () => {
  it('pins the shell over the game before telling the renderer to open', () => {
    const { calls, overlay } = setup();

    overlay.show();

    assert.deepEqual(calls, [
      'onShow',
      'show',
      ['renderer', { open: true }],
    ]);
    assert.equal(overlay.isOpen(), true);
  });

  it('hides the shell on resume, including after a silent long-press show', () => {
    const { calls, overlay } = setup();

    overlay.show({ silent: true });
    overlay.resume();

    assert.deepEqual(calls, [
      'onShow',
      'show',
      ['renderer', { open: false }],
      'hide',
      'onResume',
    ]);
    assert.equal(overlay.isOpen(), false);
  });

  it('ignores show when there is no running game', () => {
    const { calls, overlay } = setup({ running: false });

    overlay.show();

    assert.deepEqual(calls, []);
    assert.equal(overlay.isOpen(), false);
  });
});
