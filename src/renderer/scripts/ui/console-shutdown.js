/* Desligamento limpo: só um fade lento para preto. Sem vídeo, canvas, logo ou texto. */

export const SHUTDOWN_FADE_MS = 2800;

export const startConsoleShutdown = ({ onComplete, durationMs = SHUTDOWN_FADE_MS } = {}) => {
  const overlay = document.getElementById('console-shutdown');
  if (!overlay) {
    onComplete?.();
    return () => {};
  }
  overlay.classList.add('show');
  const timer = setTimeout(() => onComplete?.(), durationMs);
  return () => {
    clearTimeout(timer);
    overlay.classList.remove('show');
  };
};
