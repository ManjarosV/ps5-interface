export const APP_TITLE = 'PS5 Interface';
export const PORTABLE_MARKER_FILE = 'launcher.portable';
export const ROOT_SEARCH_DEPTH = 5;
export const DATA_DIR_NAME = 'data';
export const ELECTRON_DATA_DIR = 'electron';

export const WINDOW_BACKGROUND_COLOR = '#04060c';
export const MAX_WINDOW_WIDTH = 1600;
export const MAX_WINDOW_HEIGHT = 900;
export const ALWAYS_ON_TOP_RELEASE_MS = 400;
export const HIDE_AFTER_LAUNCH_MS = 1100;
export const GAME_WINDOW_POLL_MS = 250;
export const GAME_WINDOW_EARLY_POLL_MS = 60;
export const GAME_WINDOW_FOCUS_TIMEOUT_MS = 120000;
export const GAME_AUDIO_TIMEOUT_MS = 25000;
/* Audio detection proved unreliable (shell cues and startup blips), so the
   handoff screen is held for a fixed beat. PS skips it immediately. */
export const GAME_LOAD_HOLD_MS = 12000;
/* Zelda (Longshot) always shows a silent loading screen for ~27 s from the
   click, so it gets its own hold measured from the launch click. */
export const ZELDA_LOAD_HOLD_MS = 27000;
export const GAME_AUDIO_REVEAL_DELAY_MS = 800;
const ZELDA_TITLE_PATTERN = /zelda/i;
const LONGSHOT_PATH_PATTERN = /longshot\.exe$/i;

export const getGameLoadHoldMs = (game) => {
  const title = game?.title || '';
  const path = game?.path || game?.exe || game?.file || '';
  return ZELDA_TITLE_PATTERN.test(title) || LONGSHOT_PATH_PATTERN.test(path)
    ? ZELDA_LOAD_HOLD_MS
    : GAME_LOAD_HOLD_MS;
};

export const COMBO_CHECK_INTERVAL_MS = 40;
export const DEFAULT_COMBO_HOLD_MS = 1000;
export const KEYBOARD_SHORTCUT_KILL_GAME = 'CommandOrControl+Shift+Q';
export const KEYBOARD_SHORTCUT_TOGGLE_OVERLAY = 'CommandOrControl+Shift+L';

export const IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp|gif)$/i;
export const COVER_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];
export const CUSTOM_AVATAR_PREFIX = 'custom:';
export const CUSTOM_AVATAR_BASENAME = 'avatar-custom';
export const AVATARS_DIR_PARTS = ['assets', 'avatars'];

export const DATA_FILES = {
  config: 'config.json',
  stats: 'stats.json',
  library: 'library.json',
  collections: 'collections.json',
  pcGames: 'pcgames.json',
  controllers: 'controllers.json',
  retroAchievements: 'retroachievements.json',
  launcherLog: 'launcher.log',
};
