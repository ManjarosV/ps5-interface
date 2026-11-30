export const createGameOverlay = ({
  showWindow,
  hideWindow,
  onShow,
  onResume,
  sendToRenderer,
  isGameRunning,
}) => {
  let isOpen = false;

  const show = ({ silent = false } = {}) => {
    if (!isGameRunning() || isOpen) return;
    isOpen = true;
    onShow?.();
    showWindow();
    if (!silent) sendToRenderer('game:overlay', { open: true });
  };

  const resume = () => {
    if (!isOpen) return;
    isOpen = false;
    sendToRenderer('game:overlay', { open: false });
    hideWindow();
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
