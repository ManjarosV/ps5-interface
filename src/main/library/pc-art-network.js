import fs from 'node:fs';
import path from 'node:path';
import { resolveDataPath } from '../core/app-paths.js';
import { findPcWallpaperFile, isGeneratedPcWallpaper, removePcWallpapers } from './pc-wallpaper.js';

const SEARCH_URL = 'https://store.steampowered.com/api/storesearch/';
const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';
const REQUEST_TIMEOUT_MS = 7000;
const MIN_IMAGE_BYTES = 12000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

/* Literal, official key art / wallpapers for the installed games. */
const OFFICIAL_WALLPAPERS = [
  {
    test: /cyberpunk/i,
    urls: [
      'https://cdn-l-cyberpunk.cdprojektred.com/cyberpunk2077/nightcity/Cyberpunk2077_Above_it_all_RGB@2x.jpg',
      'https://cdn-l-cyberpunk.cdprojektred.com/cyberpunk2077/nightcity/Cyberpunk2077_Immerse_Yourself_RGB@2x.jpg',
      `${STEAM_CDN}/1091500/page_bg_generated_v6b.jpg`,
    ],
  },
  {
    test: /genshin/i,
    urls: [
      'https://hoyo.global/wp-content/uploads/2023/08/Secret-Summer-Paradise-official-wallpaper-genshin-1.jpg',
      'https://hoyo.global/wp-content/uploads/2023/08/Shadows-Motion-official-desktop-wallpaper-genshin-1.jpg',
      'https://upload-static.hoyoverse.com/hk4e/upload/fb/common.jpg',
    ],
  },
  {
    test: /valorant/i,
    urls: [
      'https://cmsassets.rgpub.io/sanity/images/dsfx7636/news/083baed63d306ee9ba41df4971ac0f6bb0222032-1920x1080.jpg?accountingTag=VAL',
      'https://media.valorant-api.com/maps/7eaecc1b-4337-bbf6-6ab9-04b8f06b3319/splash.png',
    ],
  },
  {
    test: /osu!?|osu\b/i,
    urls: [
      `${STEAM_CDN}/282070/page_bg_generated_v6b.jpg`,
      `${STEAM_CDN}/282070/library_hero.jpg`,
    ],
  },
];

const fetchWithTimeout = async (url, options = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const findSteamAppId = async (title) => {
  const url = `${SEARCH_URL}?term=${encodeURIComponent(title)}&l=english&cc=us`;
  const response = await fetchWithTimeout(url, { headers: { 'user-agent': 'PS5EmuShell/0.10' } });
  if (!response.ok) return null;
  const payload = await response.json();
  const items = Array.isArray(payload?.items) ? payload.items : [];
  if (!items.length) return null;
  const normalized = String(title).toLowerCase();
  const exact = items.find((item) => String(item.name).toLowerCase() === normalized);
  return exact?.id ?? items[0]?.id ?? null;
};

const downloadImage = async (url) => {
  const response = await fetchWithTimeout(url, {
    headers: { 'user-agent': 'Mozilla/5.0 PS5EmuShell' },
  });
  if (!response.ok) return null;
  const type = response.headers.get('content-type') || '';
  if (!type.startsWith('image/')) return null;
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < MIN_IMAGE_BYTES || buffer.length > MAX_IMAGE_BYTES) return null;
  return { buffer, extension: type.includes('png') ? '.png' : '.jpg' };
};

const saveWallpaper = async (game, urls) => {
  for (const url of urls) {
    try {
      const image = await downloadImage(url);
      if (!image) continue;
      removePcWallpapers(game.id);
      const dir = resolveDataPath('backgrounds', 'pc');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${game.id}${image.extension}`), image.buffer);
      return true;
    } catch (error) {
      console.error(`Falha ao baixar ${url} para ${game.title}`, error);
    }
  }
  return false;
};

/**
 * Baixa a arte literal do jogo. Nunca sobrescreve wallpapers manuais;
 * apenas substitui placeholders locais pela arte oficial da rede.
 */
export const downloadPcWallpaper = async (game) => {
  if (!game || !game.id) return false;
  if (findPcWallpaperFile(game.id) && !isGeneratedPcWallpaper(game.id)) return false;
  const title = game.title || path.basename(String(game.exe || ''), '.exe');
  const curated = OFFICIAL_WALLPAPERS.find((entry) => entry.test.test(title));
  if (curated && (await saveWallpaper(game, curated.urls))) return true;
  try {
    const appId = await findSteamAppId(title);
    if (!appId) return false;
    return await saveWallpaper(game, [
      `${STEAM_CDN}/${appId}/page_bg_generated_v6b.jpg`,
      `${STEAM_CDN}/${appId}/library_hero.jpg`,
      `${STEAM_CDN}/${appId}/header.jpg`,
    ]);
  } catch (error) {
    console.error(`Falha ao buscar arte online de ${game.title}`, error);
  }
  return false;
};

export const downloadAllPcWallpapers = async (games) => {
  let changed = false;
  for (const game of games) {
    if (await downloadPcWallpaper(game)) changed = true;
  }
  return changed;
};
