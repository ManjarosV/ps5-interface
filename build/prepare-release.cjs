const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PAYLOAD = path.join(ROOT, 'release-payload');
const DATA_DST = path.join(PAYLOAD, 'data');
const ASSETS_SRC = path.join(ROOT, 'assets');
const ASSETS_DST = path.join(PAYLOAD, 'assets');
const MARKER_SRC = path.join(ROOT, 'launcher.portable');
const MARKER_DST = path.join(PAYLOAD, 'launcher.portable');

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/*
 * O pacote é entregue zerado: nenhum jogo, capa, wallpaper, ícone, favorito,
 * perfil, credencial ou caminho absoluto da máquina de origem. O runtime cria
 * o config.json com os padrões e o nome de usuário do PC novo no primeiro boot.
 */
const CLEAN_DATA_FILES = {
  'pcgames.json': json([]),
  'library.json': json({ scannedAt: 0, games: [] }),
  'stats.json': json({ games: {} }),
  'retroachievements.json': json({}),
};

const CLEAN_DATA_DIRS = ['cache', 'covers', 'backgrounds'];

const writeNotes = () => {
  const notes = [
    'PS5 Interface — pacote pronto para instalar',
    '',
    '- O instalador coloca tudo em %LOCALAPPDATA%\\Programs\\PS5 Interface (pasta gravável).',
    '- launcher.portable fica ao lado do PS5Interface.exe: o app usa a pasta data/ ao lado dele.',
    '- O pacote vem ZERADO: nenhum jogo, capa, wallpaper, favorito ou conta vem incluído.',
    '- Use "Adicionar jogo" ou configure a pasta de atalhos em Configuracoes > Biblioteca.',
    '- Jogos da Steam tambem podem ser detectados automaticamente (opcao ligada por padrao).',
    '- O shell extrai o icone do .exe e busca o wallpaper quando voce adiciona cada jogo.',
    '- No primeiro boot, o config.json e criado com o nome do usuario deste PC.',
    '',
  ];
  /* BOM para o Bloco de Notas do Windows exibir os acentos corretamente. */
  fs.writeFileSync(path.join(PAYLOAD, 'LEIA-ME.txt'), `\uFEFF${notes.join('\r\n')}`);
};

fs.rmSync(PAYLOAD, { recursive: true, force: true });
fs.mkdirSync(DATA_DST, { recursive: true });
fs.mkdirSync(ASSETS_DST, { recursive: true });

fs.cpSync(MARKER_SRC, MARKER_DST);
fs.cpSync(ASSETS_SRC, ASSETS_DST, { recursive: true });

for (const dir of CLEAN_DATA_DIRS) fs.mkdirSync(path.join(DATA_DST, dir), { recursive: true });
for (const [fileName, content] of Object.entries(CLEAN_DATA_FILES)) {
  fs.writeFileSync(path.join(DATA_DST, fileName), content);
}

writeNotes();

const countFiles = (dir) => {
  let count = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = countFiles(full);
      count += nested.count;
      bytes += nested.bytes;
    } else {
      count += 1;
      bytes += fs.statSync(full).size;
    }
  }
  return { count, bytes };
};

const summary = countFiles(PAYLOAD);
console.log(
  JSON.stringify(
    {
      payload: PAYLOAD,
      files: summary.count,
      megabytes: Number((summary.bytes / 1024 / 1024).toFixed(1)),
    },
    null,
    2,
  ),
);
