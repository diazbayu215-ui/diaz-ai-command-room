import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'diaz-setup-'));
  mkdirSync(join(folder, 'scripts'));
  cpSync('scripts/setup.mjs', join(folder, 'scripts/setup.mjs'));
  cpSync('.env.example', join(folder, '.env.example'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const file = () => join(folder, '.env.local');
const settings = () => parseEnv(readFileSync(file(), 'utf8'));
/** From another folder, because people do run it like that. */
const setup = () => execFileSync(process.execPath, [join(folder, 'scripts/setup.mjs')], { cwd: tmpdir(), encoding: 'utf8' });

describe('npm run setup', () => {
  it('creates settings the server accepts, with a passcode and a secret of their own', () => {
    const output = setup();
    const first = settings();
    expect(first.APP_PASSCODE).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(first.SESSION_SECRET!.length).toBeGreaterThanOrEqual(32);
    expect(readServerConfig(first)).toMatchObject({ demo: true, auth: { passcode: first.APP_PASSCODE, secret: first.SESSION_SECRET } });
    expect(output).toContain(first.APP_PASSCODE);
    expect(output).not.toContain(first.SESSION_SECRET);

    rmSync(file());
    setup();
    expect(settings().APP_PASSCODE).not.toBe(first.APP_PASSCODE);
    expect(settings().SESSION_SECRET).not.toBe(first.SESSION_SECRET);
  });

  it.skipIf(process.platform === 'win32')('lets nobody else on the computer read the file', () => {
    setup();
    expect(statSync(file()).mode & 0o077).toBe(0);
  });

  it('never changes what is already set, and never shows a key', () => {
    const own = 'ANTHROPIC_API_KEY=sk-ant-rahasia\nAPP_PASSCODE="kode saya sendiri"\n# catatan\nSESSION_SECRET=\nDAILY_BUDGET_USD=2';
    writeFileSync(file(), own);
    const output = setup();
    expect(readFileSync(file(), 'utf8')).toMatch(
      /^ANTHROPIC_API_KEY=sk-ant-rahasia\nAPP_PASSCODE="kode saya sendiri"\n# catatan\nSESSION_SECRET=[\w-]{43}\nDAILY_BUDGET_USD=2$/,
    );
    expect(output).not.toContain('sk-ant-rahasia');
    expect(output).not.toContain('kode saya sendiri');
    expect(output).toContain('GEMINI_API_KEY');
    expect(output).not.toContain('ANTHROPIC_API_KEY');

    const complete = readFileSync(file(), 'utf8');
    setup();
    expect(readFileSync(file(), 'utf8')).toBe(complete);
  });

  it('adds what an older file does not mention', () => {
    writeFileSync(file(), 'GEMINI_API_KEY=x\r\n');
    setup();
    expect(settings()).toMatchObject({ GEMINI_API_KEY: 'x', APP_PASSCODE: expect.stringMatching(/-/), SESSION_SECRET: expect.any(String) });
    expect(existsSync(join(folder, '.env.example'))).toBe(true);
  });
});
