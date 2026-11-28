export const GUIDE_ACTIONS = Object.freeze({
  OPEN: 'open',
  RESUME: 'resume',
  POWER: 'power',
  IGNORE: 'ignore',
});

export const resolveGuideAction = ({ heldMs, holdMs, inGame, overlayOpen }) => {
  if (!Number.isFinite(heldMs) || heldMs < 0 || !Number.isFinite(holdMs) || holdMs <= 0) {
    return GUIDE_ACTIONS.IGNORE;
  }
  if (heldMs >= holdMs) return GUIDE_ACTIONS.POWER;
  if (!inGame || !overlayOpen) return GUIDE_ACTIONS.OPEN;
  return GUIDE_ACTIONS.RESUME;
};
