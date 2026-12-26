import { afterEach, describe, expect, it, vi } from 'vitest';
import { logError, redact } from '@/lib/security/log';

afterEach(() => vi.restoreAllMocks());

// Made-up keys in the two formats of Google, split so that secret scanners do not report them.
const GOOGLE_KEY = ['AIza', 'SyA1234567890abcdefghijklmnopqrstuv'].join('');
const GOOGLE_AUTH_KEY = ['AQ.', 'Ab8RN6Kabcdefghijklmnopqrstuvwxyz0123456789'].join('');

describe('redact', () => {
  it.each([
    ['x-api-key: sk-ant-api03-AbCdEf123456', 'sk-ant-api03-AbCdEf123456'],
    ['Authorization: Bearer abc.def.ghi-12345', 'abc.def.ghi-12345'],
    [`GET /v1/models?key=${GOOGLE_KEY}`, GOOGLE_KEY],
    [`token ${GOOGLE_AUTH_KEY}`, GOOGLE_AUTH_KEY],
  ])('removes credentials from %s', (line, secret) => {
    expect(redact(line)).not.toContain(secret);
  });

  it('removes the configured secrets whatever they look like', () => {
    vi.stubEnv('GEMINI_API_KEY', 'kunci-aneh-tanpa-pola');
    vi.stubEnv('APP_PASSCODE', 'buka-pintu-diaz');
    expect(redact('gagal: kunci-aneh-tanpa-pola / buka-pintu-diaz')).toBe('gagal: [disembunyikan] / [disembunyikan]');
  });

  it('keeps ordinary text readable', () => {
    expect(redact('Gemini 503 overloaded after 1200 ms')).toBe('Gemini 503 overloaded after 1200 ms');
  });
});

describe('logError', () => {
  it('never writes credentials or prompt content of a provider error', () => {
    const written: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...parts) => void written.push(parts.map(String).join(' ')));
    const error = Object.assign(new Error('401 invalid x-api-key sk-ant-api03-SECRET99'), {
      status: 401,
      headers: { 'x-api-key': 'sk-ant-api03-SECRET99' },
      request: { body: 'resep rahasia perusahaan' },
    });
    logError('claude.answer', error);
    expect(written.join('\n')).toContain('claude.answer');
    expect(written.join('\n')).toContain('401');
    expect(written.join('\n')).not.toContain('SECRET99');
    expect(written.join('\n')).not.toContain('resep rahasia');
  });
});
