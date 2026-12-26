import { describe, expect, it } from 'vitest';
import { clientKey, isSameOrigin, readJsonBody } from '@/lib/security/request-guard';

const request = (headers: Record<string, string>, url = 'https://room.example/api/runs') =>
  new Request(url, { method: 'POST', headers, body: '{}' });

describe('isSameOrigin', () => {
  it('accepts the app itself and rejects other sites', () => {
    expect(isSameOrigin(request({ origin: 'https://room.example', host: 'room.example' }), null)).toBe(true);
    expect(isSameOrigin(request({ origin: 'https://evil.example', host: 'room.example' }), null)).toBe(false);
  });

  it('rejects look-alike hosts', () => {
    expect(isSameOrigin(request({ origin: 'https://room.example.evil.com', host: 'room.example' }), null)).toBe(false);
  });

  it('rejects a request that names no origin', () => {
    expect(isSameOrigin(request({ host: 'room.example' }), null)).toBe(false);
    expect(isSameOrigin(request({ origin: 'null', host: 'room.example' }), null)).toBe(false);
  });

  it('accepts a browser that proves the request is same-origin', () => {
    expect(isSameOrigin(request({ 'sec-fetch-site': 'same-origin', host: 'room.example' }), null)).toBe(true);
    expect(isSameOrigin(request({ 'sec-fetch-site': 'cross-site', host: 'room.example' }), null)).toBe(false);
  });

  it('only trusts APP_ORIGIN when it is set, whatever the Host header says', () => {
    const forged = request({ origin: 'https://evil.example', host: 'evil.example' });
    expect(isSameOrigin(forged, 'https://room.example')).toBe(false);
    expect(isSameOrigin(request({ origin: 'https://room.example', host: 'internal:3000' }), 'https://room.example')).toBe(true);
  });
});

describe('readJsonBody', () => {
  const post = (body: string, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
    new Request('https://room.example/api', { method: 'POST', headers, body });

  it('parses JSON within the limit', async () => {
    expect(await readJsonBody(post('{"a":1}'), 100)).toEqual({ ok: true, value: { a: 1 } });
  });

  it('refuses a body over the limit even when the declared length lies', async () => {
    const big = post(JSON.stringify({ a: 'x'.repeat(500) }));
    expect(await readJsonBody(big, 100)).toEqual({ ok: false, reason: 'too_large' });
  });

  it('refuses form posts, which other sites can send without a preflight', async () => {
    expect(await readJsonBody(post('{"a":1}', { 'content-type': 'text/plain' }), 100)).toEqual({ ok: false, reason: 'not_json' });
  });

  it('refuses broken JSON', async () => {
    expect(await readJsonBody(post('{"a":'), 100)).toEqual({ ok: false, reason: 'not_json' });
  });
});

describe('clientKey', () => {
  it('uses the address added by the nearest proxy, which the client cannot forge', () => {
    expect(clientKey(request({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }))).toBe('203.0.113.9');
  });

  it('falls back to one shared key', () => {
    expect(clientKey(request({}))).toBe('local');
  });
});
