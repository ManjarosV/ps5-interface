import fs from 'node:fs';
import path from 'node:path';
import { COVER_IMAGE_EXTENSIONS } from '../constants/app.js';
import { resolveDataPath } from '../core/app-paths.js';
import { readJsonFileOrDefault, writeJsonFile } from '../core/json-file.js';
import { findPcGameIconFile, listPcGames, savePcGameIcon } from './pc-games.js';

const GENERATED_MARKER_FILE = ['cache', 'pc-generated-wallpapers.json'];

const readGeneratedWallpapers = () =>
  readJsonFileOrDefault(resolveDataPath(...GENERATED_MARKER_FILE), []);

/* IDs marked here hold a temporary placeholder that online art may replace. */
export const isGeneratedPcWallpaper = (gameId) =>
  readGeneratedWallpapers().includes(String(gameId));

const markGeneratedWallpaper = (gameId, isGenerated) => {
  const ids = readGeneratedWallpapers().filter((id) => id !== String(gameId));
  if (isGenerated) ids.push(String(gameId));
  writeJsonFile(resolveDataPath(...GENERATED_MARKER_FILE), ids);
};

export const clearGeneratedPcWallpaper = (gameId) => markGeneratedWallpaper(gameId, false);

export const findPcWallpaperFile = (gameId) => {
  const dir = resolveDataPath('backgrounds', 'pc');
  return COVER_IMAGE_EXTENSIONS.map((extension) => path.join(dir, `${gameId}${extension}`)).find(
    (file) => fs.existsSync(file),
  );
};

export const removePcWallpapers = (gameId) => {
  for (const extension of COVER_IMAGE_EXTENSIONS) {
    fs.rmSync(path.join(resolveDataPath('backgrounds', 'pc'), `${gameId}${extension}`), {
      force: true,
    });
  }
  clearGeneratedPcWallpaper(gameId);
};

const findCachedCoverFile = (gameId) =>
  COVER_IMAGE_EXTENSIONS.map((extension) =>
    resolveDataPath('cache', 'covers', 'pc', `${gameId}${extension}`),
  ).find((file) => fs.existsSync(file));

/* Placeholder only: a real wallpaper is downloaded right after by pc-art-network. */
export const ensurePcWallpaper = (gameId) => {
  if (findPcWallpaperFile(gameId)) return false;
  const cover = findCachedCoverFile(gameId);
  if (!cover) return false;
  const target = path.join(resolveDataPath('backgrounds', 'pc'), `${gameId}.png`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(cover, target);
  markGeneratedWallpaper(gameId, true);
  return true;
};

export const ensurePcGameArt = async (game, readFileIcon) => {
  let changed = false;
  if (!findPcGameIconFile(game.id)) {
    changed = Boolean(await savePcGameIcon(game.id, game.exe, readFileIcon));
  }
  if (ensurePcWallpaper(game.id)) changed = true;
  return changed;
};

export const ensureAllPcGameArt = async (readFileIcon) => {
  let changed = false;
  for (const game of listPcGames()) {
    try {
      if (await ensurePcGameArt(game, readFileIcon)) changed = true;
    } catch (error) {
      console.error(`Falha ao preparar arte de ${game.title}`, error);
    }
    /* Reading native icons can be slow; yield so IPC and rendering keep flowing. */
    await new Promise((resolve) => setImmediate(resolve));
  }
  return changed;
};
