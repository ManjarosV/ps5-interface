const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const RCEDIT_PATH = path.join(ROOT, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
const LEVEL = 'requireAdministrator';

const targets = [
  path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'),
  path.join(ROOT, 'dist', 'win-unpacked', 'PS5Interface.exe'),
];

const patched = [];
const skipped = [];
for (const executablePath of targets) {
  if (!fs.existsSync(executablePath)) continue;
  try {
    execFileSync(RCEDIT_PATH, [executablePath, '--set-requested-execution-level', LEVEL], {
      stdio: 'ignore',
    });
    patched.push(path.relative(ROOT, executablePath));
  } catch {
    /* Executavel em uso: o flag RUNASADMIN do registro cobre a proxima inicializacao. */
    skipped.push(path.relative(ROOT, executablePath));
  }
}

console.log(`Execucao como administrador habilitada em: ${patched.join(', ') || 'nenhum executavel encontrado'}`);
if (skipped.length) {
  console.warn(`Executaveis em uso (manifest sera aplicado depois): ${skipped.join(', ')}`);
}
