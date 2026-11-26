/* PS5 shutdown screen: the user's clip is drawn frame by frame on the canvas.
   The <video> is only an off-screen source; nothing of it shows in the window.
   Frames are drawn only when decoded, so playback stays light and smooth. */

const DEFAULT_VIDEO = new URL('../../video/shutdown-screen.mp4', import.meta.url).href;

export const SHUTDOWN_EFFECT = {
  endSec: 5.28,
  maxWallMs: 12000,
  fallbackMs: 1500,
};

export const startConsoleShutdown = ({ canvas, onComplete, videoSrc } = {}) => {
  if (!canvas) {
    onComplete?.();
    return () => {};
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    onComplete?.();
    return () => {};
  }

  const config = SHUTDOWN_EFFECT;
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.display = 'none';
  document.body.appendChild(video);

  const useFrameCallback = typeof video.requestVideoFrameCallback === 'function';
  let width = 0;
  let height = 0;
  let frameId = 0;
  let watchdog = 0;
  let fallbackTimer = 0;
  let finished = false;

  const draw = () => {
    if (video.readyState < 2 || !video.videoWidth) return;
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
    const drawWidth = video.videoWidth * scale;
    const drawHeight = video.videoHeight * scale;
    ctx.drawImage(video, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    width = rect.width || window.innerWidth;
    height = rect.height || window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    draw();
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    if (useFrameCallback) video.cancelVideoFrameCallback?.(frameId);
    else cancelAnimationFrame(frameId);
    clearTimeout(watchdog);
    clearTimeout(fallbackTimer);
    window.removeEventListener('resize', resize);
    video.removeEventListener('loadeddata', begin);
    video.removeEventListener('error', onError);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    onComplete?.();
  };

  const onFrame = (now, metadata) => {
    draw();
    if (video.ended || (metadata?.mediaTime ?? video.currentTime) >= config.endSec) {
      finish();
      return;
    }
    frameId = video.requestVideoFrameCallback(onFrame);
  };

  const onTick = () => {
    draw();
    if (video.ended || video.currentTime >= config.endSec) {
      finish();
      return;
    }
    frameId = requestAnimationFrame(onTick);
  };

  const begin = () => {
    video.play().catch(() => {});
    frameId = useFrameCallback ? video.requestVideoFrameCallback(onFrame) : requestAnimationFrame(onTick);
  };

  const onError = () => {
    if (!finished) fallbackTimer = setTimeout(finish, config.fallbackMs);
  };

  video.addEventListener('loadeddata', begin, { once: true });
  video.addEventListener('error', onError);
  video.src = videoSrc || DEFAULT_VIDEO;
  resize();
  window.addEventListener('resize', resize);
  watchdog = setTimeout(finish, config.maxWallMs);

  return () => {
    finish();
  };
};
