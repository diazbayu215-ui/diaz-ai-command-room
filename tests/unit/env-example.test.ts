import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** Set by the hosting company, never by Diaz. */
const FROM_THE_HOST = ['VERCEL', 'AWS_LAMBDA_FUNCTION_NAME', 'NETLIFY', 'NODE_ENV'];

const example = read('.env.example');
/** A line that starts with "#" shows the value that applies when nothing is set. */
const entries = [...example.matchAll(/^(#\s?)?([A-Z][A-Z0-9_]+)=(.*)$/gm)].map(([, comment, name, value]) => ({ name: name!, value: value!, active: !comment }));

describe('.env.example', () => {
  it('lists every variable the app reads, and nothing else', () => {
    const inConfig = [...read('src/config/env.ts').matchAll(/env, '([A-Z][A-Z0-9_]+)'/g)].map((match) => match[1]!);
    const elsewhere = ['next.config.ts', 'src/proxy.ts', 'src/lib/server/runtime.ts'].flatMap((path) =>
      [...read(path).matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((match) => match[1]!),
    );
    const used = new Set([...inConfig, ...elsewhere].filter((name) => !FROM_THE_HOST.includes(name)));
    expect(used.size).toBeGreaterThan(25);
    expect([...new Set(entries.map((entry) => entry.name))].sort()).toEqual([...used].sort());
  });

  it('contains no credential', () => {
    const secrets = entries.filter(({ name }) => /KEY|TOKEN$|SECRET|PASSCODE/.test(name));
    expect(secrets.length).toBeGreaterThanOrEqual(6);
    for (const { name, value } of secrets) expect(`${name}=${value}`).toBe(`${name}=`);
  });

  it('shows the values that really apply when nothing is set', () => {
    const shown = Object.fromEntries(entries.filter(({ value }) => value !== '').map(({ name, value }) => [name, value]));
    delete shown.MODEL_PRICES_JSON;
    delete shown.APP_ORIGIN;
    const { searchPrice: shownPrice, runDeadlineMs: _shownDeadline, ...documented } = readServerConfig(shown);
    const { searchPrice, runDeadlineMs: _deadline, ...real } = readServerConfig({});
    expect(documented).toEqual(real);
    expect(shownPrice!.usdPerThousand).toBe(searchPrice!.usdPerThousand);
  });

  it('gives examples in a format the app accepts', () => {
    const { MODEL_PRICES_JSON, APP_ORIGIN } = Object.fromEntries(entries.map(({ name, value }) => [name, value]));
    expect(Object.keys(readServerConfig({ MODEL_PRICES_JSON, APP_ORIGIN }).priceOverrides)).toHaveLength(1);
  });
});
