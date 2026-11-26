import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getConfig, resolveConfigPath } from '../core/config-store.js';
import { calculateGameId } from './rom-titles.js';
import { createPcGame, listPcGames } from './pc-games.js';
import { ensurePcGameArt } from './pc-wallpaper.js';
import { downloadPcWallpaper } from './pc-art-network.js';
import { discoverSteamGames } from './steam-scanner.js';

const runExecFile = promisify(execFile);
const SCAN_INTERVAL_MS = 60_000;

const AUXILIARY_PATTERN =
  /^(unins\d*|uninstall|setup|install|update|updater|patch|patcher|crashpad|crash|redist|vcredist|dxsetup|directx|bootstrapper|launcher|helper|service|report|readme|license|debug|tools?)/i;
const AUXILIARY_SEGMENTS = [
  'crashpad',
  'redist',
  '__installer',
  'thirdparty',
  'third-party',
  'vcredist',
  'dotnet',
  'uninstall',
];

const isAuxiliary = (value) => {
  const name = path.basename(String(value || ''), path.extname(String(value || '')));
  if (!name || AUXILIARY_PATTERN.test(name)) return true;
  const normalized = String(value || '').toLowerCase();
  return AUXILIARY_SEGMENTS.some((segment) => normalized.includes(segment));
};

const quotePowershell = (value) => String(value).replace(/'/g, "''");

const defaultShortcutDirs = () =>
  [
    path.join(os.homedir(), 'Desktop', 'Jogos'),
    path.join(os.homedir(), 'Desktop', 'Games'),
    path.join(os.homedir(), 'Documents', 'Jogos'),
    path.join(os.homedir(), 'Documents', 'Games'),
  ].filter((dir) => {
    try {
      return fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });

export const resolveShortcutDirs = () => {
  const configured = getConfig().pcShortcutsDir;
  if (configured) {
    const dir = resolveConfigPath(configured);
    return fs.existsSync(dir) ? [dir] : [];
  }
  return defaultShortcutDirs();
};

const readShortcuts = async (dir) => {
  if (!dir || !fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(lnk|exe)$/i.test(entry.name))
    .map((entry) => path.join(dir, entry.name));
  if (!entries.length) return [];

  const direct = entries.filter((file) => file.toLowerCase().endsWith('.exe'));
  const links = entries.filter((file) => file.toLowerCase().endsWith('.lnk'));
  const resolved = [];

  if (links.length) {
    const list = links.map((file) => `'${quotePowershell(file)}'`).join(',');
    const script = `
      $shell = New-Object -ComObject WScript.Shell
      @(${list}) | ForEach-Object {
        $link = $shell.CreateShortcut($_)
        [pscustomobject]@{ name = [System.IO.Path]::GetFileNameWithoutExtension($_); target = $link.TargetPath }
      } | ConvertTo-Json -Compress
    `;
    try {
      const { stdout } = await runExecFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout.trim() || '[]');
      resolved.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch (error) {
      console.error('Falha ao ler atalhos de jogos', error);
    }
  }

  return [
    ...resolved,
    ...direct.map((file) => ({ name: path.basename(file, path.extname(file)), target: file })),
  ];
};

export const createShortcutScanner = (context) => {
  let timer = null;
  let watchers = [];
  let isScanning = false;

  const scan = async () => {
    if (isScanning) return [];
    isScanning = true;
    const added = [];
    try {
      const dirs = resolveShortcutDirs();
      const shortcutEntries = (await Promise.all(dirs.map(readShortcuts))).flat();
      const steamEntries =
        getConfig().steamAutoDetect === false
          ? []
          : discoverSteamGames().map((game) => ({ name: game.title, target: game.exe }));
      const shortcuts = [...shortcutEntries, ...steamEntries];
      const knownIds = new Set(listPcGames().map((game) => game.id));

      for (const shortcut of shortcuts) {
        const exe = path.resolve(String(shortcut.target || ''));
        if (!exe || !/\.exe$/i.test(exe) || !fs.existsSync(exe)) continue;
        const title = String(shortcut.name || path.basename(exe, '.exe')).trim();
        if (!title || isAuxiliary(title) || isAuxiliary(exe)) continue;
        const id = calculateGameId(`pc|${exe.toLowerCase()}`);
        if (knownIds.has(id)) continue;

        const result = await createPcGame(exe, title, context.readFileIcon);
        if (!result.ok) continue;
        knownIds.add(result.id);
        await ensurePcGameArt({ id: result.id, exe }, context.readFileIcon);
        await downloadPcWallpaper({ id: result.id, title, exe });
        added.push({ id: result.id, title, exe });
      }

      if (added.length) {
        await context.rescanLibrary();
        context.sendToRenderer('pcgames:discovered', added);
      }
      return added;
    } finally {
      isScanning = false;
    }
  };

  const start = () => {
    void scan();
    timer = setInterval(() => void scan(), SCAN_INTERVAL_MS);
    const rewatch = () => {
      for (const watcher of watchers) watcher.close();
      watchers = [];
      for (const dir of resolveShortcutDirs()) {
        try {
          const watcher = fs.watch(dir, { persistent: false }, () => void scan());
          watchers.push(watcher);
        } catch {
          // A pasta pode não existir ainda; a varredura periódica cobre isso.
        }
      }
    };
    rewatch();
    return rewatch;
  };

  const stop = () => {
    clearInterval(timer);
    timer = null;
    for (const watcher of watchers) watcher.close();
    watchers = [];
  };

  return { scan, start, stop };
};
