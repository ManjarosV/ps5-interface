import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const AUXILIARY_NAME =
  /^(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crash|crashpad|crashhandler|unitycrashhandler|redist|vcredist|dxsetup|directx|bootstrapper|launcher|helper|service|report|readme|license|debug|tools?)/i;
const AUXILIARY_DIR =
  /(_commonredist|redistributable|redistribute|__installer|third[-_]?party|vcredist|dotnet|crashpad|support|tools)/i;
const AUXILIARY_SUFFIX =
  /(launcher|crashhandler|crashpad|unins\d*|uninstall|installer|updater|patcher|bootstrapper|helper|service)$/i;

const isDirectory = (dir) => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

const unescapeVdf = (value) => value.replace(/\\\\/g, '\\').replace(/\\"/g, '"');

const escapeRegexKey = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const parseVdfString = (content, key) => {
  const pattern = new RegExp(`"${escapeRegexKey(key)}"\\s+"((?:\\\\.|[^"\\\\])*)"`);
  const match = String(content).match(pattern);
  return match ? unescapeVdf(match[1]) : null;
};

export const parseLibraryFolders = (content) =>
  [...String(content).matchAll(/"path"\s+"((?:\\.|[^"\\])*)"/g)]
    .map((match) => unescapeVdf(match[1]))
    .filter(Boolean);

export const parseAppManifest = (content) => ({
  name: parseVdfString(content, 'name'),
  installDir: parseVdfString(content, 'installdir'),
});

const readRegistrySteamPath = () => {
  const queries = [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
    ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'],
  ];
  for (const [key, valueName] of queries) {
    try {
      const { stdout } = execFileSync('reg', ['query', key, '/v', valueName], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
      });
      const line = stdout.split(/\r?\n/).find((candidate) => candidate.includes(valueName));
      const match = line?.match(/REG_(?:SZ|EXPAND_SZ)\s+(.+)$/);
      if (match?.[1]?.trim()) return match[1].trim();
    } catch {
      // Registro ausente: cai para os caminhos conhecidos.
    }
  }
  return null;
};

export const findSteamPath = (explicitPath) => {
  if (explicitPath && isDirectory(explicitPath)) return explicitPath;
  const candidates = [
    process.env.STEAM_PATH,
    readRegistrySteamPath(),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(os.homedir(), 'Steam'),
  ].filter(Boolean);
  return candidates.find((candidate) => isDirectory(path.join(candidate, 'steamapps'))) ?? null;
};

export const listSteamLibraries = (steamPath) => {
  const roots = new Set();
  if (!steamPath) return [];
  if (isDirectory(path.join(steamPath, 'steamapps'))) roots.add(steamPath);
  const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  if (fs.existsSync(vdfPath)) {
    let content;
    try {
      content = fs.readFileSync(vdfPath, 'utf8');
    } catch {
      content = '';
    }
    for (const libraryPath of parseLibraryFolders(content)) {
      if (isDirectory(path.join(libraryPath, 'steamapps'))) roots.add(libraryPath);
    }
  }
  return [...roots];
};

const isSteamAuxiliary = (filePath) => {
  const base = path.basename(filePath, path.extname(filePath));
  return AUXILIARY_NAME.test(base) || AUXILIARY_DIR.test(filePath.replace(/\\/g, '/'));
};

const collectExecutables = (dir, maxDepth, depth = 0, found = []) => {
  if (depth > maxDepth) return found;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!AUXILIARY_DIR.test(entry.name)) collectExecutables(full, maxDepth, depth + 1, found);
    } else if (entry.isFile() && /\.exe$/i.test(entry.name) && !isSteamAuxiliary(full)) {
      found.push(full);
    }
  }
  return found;
};

const normalizeTitle = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const pickSteamExecutable = (gameDir, title) => {
  if (!isDirectory(gameDir)) return null;
  const executables = collectExecutables(gameDir, 3);
  if (!executables.length) return null;
  const titleKey = normalizeTitle(title).slice(0, 10);
  const scored = executables.map((exe) => {
    const base = path.basename(exe, '.exe');
    const baseKey = normalizeTitle(base);
    const depth = path.relative(gameDir, exe).split(path.sep).length;
    let score = 100 - depth * 12;
    if (AUXILIARY_SUFFIX.test(base)) score -= 120;
    if (titleKey && (baseKey.includes(titleKey) || titleKey.includes(baseKey))) score += 80;
    try {
      score += Math.min(25, Math.log2(Math.max(fs.statSync(exe).size, 1024) / 1024 / 1024) * 5);
    } catch {
      // Executável pode ter sumido entre a leitura e o stat.
    }
    return { exe, score };
  });
  scored.sort((a, b) => b.score - a.score || a.exe.localeCompare(b.exe));
  return scored[0].exe;
};

export const discoverSteamGames = ({ steamPath } = {}) => {
  const root = findSteamPath(steamPath);
  if (!root) return [];
  const games = [];
  const seen = new Set();

  for (const library of listSteamLibraries(root)) {
    const appsDir = path.join(library, 'steamapps');
    let files;
    try {
      files = fs.readdirSync(appsDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of files) {
      if (!entry.isFile() || !/^appmanifest_\d+\.acf$/i.test(entry.name)) continue;
      let content;
      try {
        content = fs.readFileSync(path.join(appsDir, entry.name), 'utf8');
      } catch {
        continue;
      }
      const { name, installDir } = parseAppManifest(content);
      if (!name || !installDir) continue;
      const gameDir = path.join(appsDir, 'common', installDir);
      if (!isDirectory(gameDir) || isSteamAuxiliary(gameDir)) continue;
      const exe = pickSteamExecutable(gameDir, name);
      if (!exe) continue;
      const key = exe.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      games.push({ title: name, exe });
    }
  }
  return games;
};
