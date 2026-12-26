import { describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';
import { accessPolicy, createSessionToken, isPasscodeCorrect, verifySessionToken } from '@/lib/security/session';

const SECRET = 'a'.repeat(40);
const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 26);

describe('session token', () => {
  it('is accepted until it expires', () => {
    const token = createSessionToken({ secret: SECRET, passcode: 'rahasia-diaz', days: 30, now });
    expect(verifySessionToken(token, { secret: SECRET, passcode: 'rahasia-diaz', now: now + 29 * DAY })).toBe(true);
    expect(verifySessionToken(token, { secret: SECRET, passcode: 'rahasia-diaz', now: now + 31 * DAY })).toBe(false);
  });

  it('is rejected when signed with another secret', () => {
    const token = createSessionToken({ secret: 'b'.repeat(40), passcode: 'rahasia-diaz', days: 30, now });
    expect(verifySessionToken(token, { secret: SECRET, passcode: 'rahasia-diaz', now })).toBe(false);
  });

  it('is rejected when the expiry was edited', () => {
    const token = createSessionToken({ secret: SECRET, passcode: 'rahasia-diaz', days: 1, now });
    const [, ...rest] = token.split('.');
    const forged = [String(now + 3_650 * DAY), ...rest].join('.');
    expect(verifySessionToken(forged, { secret: SECRET, passcode: 'rahasia-diaz', now })).toBe(false);
  });

  it('stops working on every device once the passcode changes', () => {
    const token = createSessionToken({ secret: SECRET, passcode: 'rahasia-diaz', days: 30, now });
    expect(verifySessionToken(token, { secret: SECRET, passcode: 'sandi-baru-1', now })).toBe(false);
  });

  it.each(['', 'abc', '1.2', '.', 'NaN.x.y', '99999999999999.a.b'])('rejects garbage: %j', (token) => {
    expect(verifySessionToken(token, { secret: SECRET, passcode: 'rahasia-diaz', now })).toBe(false);
  });

  it('never contains the passcode', () => {
    expect(createSessionToken({ secret: SECRET, passcode: 'rahasia-diaz', days: 1, now })).not.toContain('rahasia');
  });
});

describe('isPasscodeCorrect', () => {
  it('compares the whole passcode', () => {
    expect(isPasscodeCorrect('rahasia-diaz', 'rahasia-diaz')).toBe(true);
    expect(isPasscodeCorrect('rahasia-dia', 'rahasia-diaz')).toBe(false);
    expect(isPasscodeCorrect('rahasia-diaz ', 'rahasia-diaz')).toBe(false);
    expect(isPasscodeCorrect('', 'rahasia-diaz')).toBe(false);
  });
});

describe('accessPolicy', () => {
  const auth = { APP_PASSCODE: 'rahasia-diaz', SESSION_SECRET: SECRET };

  it('locks an app with real keys until a passcode exists, so nobody else can spend the budget', () => {
    expect(accessPolicy(readServerConfig({ ANTHROPIC_API_KEY: 'k' }))).toBe('unconfigured');
    expect(accessPolicy(readServerConfig({ GEMINI_API_KEY: 'k', APP_PASSCODE: 'rahasia-diaz' }))).toBe('unconfigured');
  });

  it('asks for the passcode once it is configured', () => {
    expect(accessPolicy(readServerConfig({ ANTHROPIC_API_KEY: 'k', ...auth }))).toBe('passcode');
    expect(accessPolicy(readServerConfig(auth))).toBe('passcode');
  });

  it('opens a pure demo, which costs nothing', () => {
    expect(accessPolicy(readServerConfig({}))).toBe('open');
  });

  it('keeps the lock when demo mode is forced on while real keys are present', () => {
    expect(accessPolicy(readServerConfig({ ANTHROPIC_API_KEY: 'k', DEMO_MODE: 'true' }))).toBe('unconfigured');
  });
});
