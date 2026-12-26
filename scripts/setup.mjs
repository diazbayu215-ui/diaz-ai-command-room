/**
 * Prepares .env.local: every installation gets its own passcode and session secret.
 * What is already set never changes, and API keys are never printed.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Aplikasi ini perlu Node.js 22.18 atau lebih baru, yang terpasang ${process.versions.node}. Unduh versi LTS di https://nodejs.org`);
  process.exit(1);
}
// Older versions of Node.js do not have this function, so it is loaded after the check above.
const { parseEnv } = await import('node:util');

/** Without characters that look alike on a phone, such as 0 and o, or 1 and l. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const word = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const inProject = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

const file = inProject('.env.local');
const isNew = !existsSync(file);
const before = readFileSync(isNew ? inProject('.env.example') : file, 'utf8');
let content = before;

/** Fills a setting that is still empty and says whether it did. */
function fill(name, value) {
  if (parseEnv(content)[name]?.trim()) return false;
  const line = new RegExp(`^${name}[ \\t]*=.*$`, 'm');
  if (line.test(content)) content = content.replace(line, () => `${name}=${value}`);
  else content += `${content === '' || content.endsWith('\n') ? '' : '\n'}${name}=${value}\n`;
  return true;
}

const passcode = [word(), word(), word()].join('-');
const hasNewPasscode = fill('APP_PASSCODE', passcode);
fill('SESSION_SECRET', randomBytes(32).toString('base64url'));

if (content === before) {
  console.log('.env.local sudah punya kode akses dan rahasia sesi. Tidak ada yang diubah.');
} else {
  writeFileSync(file, content, { mode: 0o600 });
  console.log(isNew ? '.env.local sudah dibuat.' : '.env.local sudah dilengkapi. Isi yang sudah ada tidak diubah.');
}
if (hasNewPasscode) {
  console.log(`\n  Kode akses Anda: ${passcode}\n\nKode ini diminta saat masuk ke aplikasi. Anda bisa menggantinya di .env.local (APP_PASSCODE).`);
}

const missing = ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY'].filter((name) => !parseEnv(content)[name]?.trim());
const steps = [
  ...(missing.length > 0 ? [`Buka .env.local dan isi ${missing.join(' dan ')}.${missing.length === 2 ? ' Selama keduanya kosong, aplikasi berjalan sebagai DEMO.' : ''}`] : []),
  'Jalankan "npm run build", lalu "npm start".',
  'Buka http://localhost:3000',
];
console.log(`\nBerikutnya:\n${steps.map((step, index) => `  ${index + 1}. ${step}`).join('\n')}`);
