import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  discoverSteamGames,
  parseAppManifest,
  parseLibraryFolders,
  parseVdfString,
  pickSteamExecutable,
} from '../../src/main/library/steam-scanner.js';

const makeTempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ps5-steam-'));

test('parseVdfString lê chaves com espaços e aspas escapadas', () => {
  const content = String.raw`
  "AppState"
  {
    "name"    "Meu Jogo\" Especial"
    "installdir"    "Meu Jogo"
  }`;
  assert.equal(parseVdfString(content, 'name'), 'Meu Jogo" Especial');
  assert.equal(parseVdfString(content, 'installdir'), 'Meu Jogo');
  assert.equal(parseVdfString(content, 'ausente'), null);
});

test('parseLibraryFolders ignora valores vazios e normaliza barras', () => {
  const content = String.raw`
  "libraryfolders"
  {
    "0" { "path"  "D:\\Steam" }
    "1" { "path"  "E:\\Jogos\\Steam" }
    "2" { "path"  "" }
  }`;
  assert.deepEqual(parseLibraryFolders(content), ['D:\\Steam', 'E:\\Jogos\\Steam']);
});

test('parseAppManifest combina nome e pasta de instalação', () => {
  const content = '"AppState"\n{\n"name"\t"Cyberpunk"\n"installdir"\t"Cyberpunk 2077"\n}';
  assert.deepEqual(parseAppManifest(content), { name: 'Cyberpunk', installDir: 'Cyberpunk 2077' });
});

test('pickSteamExecutable prefere o exe com nome parecido e ignora auxiliares', (t) => {
  const root = makeTempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  fs.mkdirSync(path.join(root, '_CommonRedist'), { recursive: true });
  fs.writeFileSync(path.join(root, '_CommonRedist', 'dxsetup.exe'), 'x');
  fs.writeFileSync(path.join(root, 'unins000.exe'), 'x');
  fs.mkdirSync(path.join(root, 'bin', 'x64'), { recursive: true });
  fs.writeFileSync(path.join(root, 'bin', 'x64', 'Game.exe'), 'x'.repeat(2048));
  fs.writeFileSync(path.join(root, 'GameLauncher.exe'), 'x');

  assert.equal(pickSteamExecutable(root, 'Game'), path.join(root, 'bin', 'x64', 'Game.exe'));
});

test('discoverSteamGames encontra jogos em bibliotecas adicionais', (t) => {
  const root = makeTempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const steamRoot = path.join(root, 'Steam');
  const extraRoot = path.join(root, 'Extra');
  const steamApps = path.join(steamRoot, 'steamapps');
  const extraApps = path.join(extraRoot, 'steamapps');
  fs.mkdirSync(steamApps, { recursive: true });
  fs.mkdirSync(extraApps, { recursive: true });

  fs.writeFileSync(
    path.join(steamApps, 'libraryfolders.vdf'),
    `"libraryfolders"\n{\n"0"\n{\n"path"\t"${extraRoot.replace(/\\/g, '\\\\')}"\n}\n}`,
  );

  const gameDir = path.join(extraApps, 'common', 'Jogo de Teste');
  fs.mkdirSync(path.join(gameDir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(gameDir, 'bin', 'Jogo.exe'), 'x');
  fs.writeFileSync(
    path.join(extraApps, 'appmanifest_12345.acf'),
    '"AppState"\n{\n"name"\t"Jogo de Teste"\n"installdir"\t"Jogo de Teste"\n}',
  );

  const games = discoverSteamGames({ steamPath: steamRoot });
  assert.deepEqual(games, [{ title: 'Jogo de Teste', exe: path.join(gameDir, 'bin', 'Jogo.exe') }]);
});
