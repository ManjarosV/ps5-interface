export const createGameOverlay = ({
  restoreWindow,
  hideWindow,
  onShow,
  onResume,
  sendToRenderer,
  isGameRunning,
  shouldHideOnResume,
}) => {
  let isOpen = false;

  const show = ({ silent = false } = {}) => {
    if (!isGameRunning() || isOpen) return;
    isOpen = true;
    onShow?.();
    restoreWindow();
    if (!silent) sendToRenderer('game:overlay', { open: true });
  };

  const resume = () => {
    if (!isOpen) return;
    isOpen = false;
    sendToRenderer('game:overlay', { open: false });
    if (shouldHideOnResume?.() !== false) hideWindow();
    onResume?.();
  };

  return {
    show,
    resume,
    toggle: () => (isOpen ? resume() : show()),
    isOpen: () => isOpen,
    reset: () => {
      isOpen = false;
    },
  };
};
