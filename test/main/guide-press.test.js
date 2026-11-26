import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GUIDE_ACTIONS,
  resolveGuideAction,
} from '../../src/main/input/guide-press.js';

describe('resolveGuideAction', () => {
  it('opens the control center on a short press during a game', () => {
    assert.equal(
      resolveGuideAction({ heldMs: 120, holdMs: 620, inGame: true, overlayOpen: false }),
      GUIDE_ACTIONS.OPEN,
    );
  });

  it('resumes the game on a short press while the overlay is open', () => {
    assert.equal(
      resolveGuideAction({ heldMs: 140, holdMs: 620, inGame: true, overlayOpen: true }),
      GUIDE_ACTIONS.RESUME,
    );
  });

  it('opens the power menu on a long press, including from the shell', () => {
    assert.equal(
      resolveGuideAction({ heldMs: 700, holdMs: 620, inGame: true, overlayOpen: false }),
      GUIDE_ACTIONS.POWER,
    );
    assert.equal(
      resolveGuideAction({ heldMs: 700, holdMs: 620, inGame: false, overlayOpen: false }),
      GUIDE_ACTIONS.POWER,
    );
  });

  it('still opens the control center on a short shell press', () => {
    assert.equal(
      resolveGuideAction({ heldMs: 90, holdMs: 620, inGame: false, overlayOpen: false }),
      GUIDE_ACTIONS.OPEN,
    );
  });

  it('ignores invalid or stuck timing data', () => {
    assert.equal(
      resolveGuideAction({ heldMs: -1, holdMs: 620, inGame: true, overlayOpen: false }),
      GUIDE_ACTIONS.IGNORE,
    );
    assert.equal(
      resolveGuideAction({ heldMs: 100, holdMs: 0, inGame: true, overlayOpen: false }),
      GUIDE_ACTIONS.IGNORE,
    );
  });
});
