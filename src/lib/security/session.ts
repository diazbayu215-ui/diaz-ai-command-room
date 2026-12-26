import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ServerConfig } from '@/config/env';

export const SESSION_COOKIE = 'diaz_session';

const DAY_MS = 86_400_000;

function sameBytes(left: string, right: string): boolean {
  // Hashing first gives both sides equal length, which timingSafeEqual requires.
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(left), digest(right));
}

/** The passcode is part of the signing key, so changing it signs out every device. */
function sign(payload: string, secret: string, passcode: string): string {
  const key = createHmac('sha256', secret).update(`diaz-session-v1:${passcode}`).digest();
  return createHmac('sha256', key).update(payload).digest('base64url');
}

export function createSessionToken(options: { secret: string; passcode: string; days: number; now?: number }): string {
  const expiresAt = (options.now ?? Date.now()) + options.days * DAY_MS;
  const payload = `${expiresAt}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${sign(payload, options.secret, options.passcode)}`;
}

export function verifySessionToken(token: string, options: { secret: string; passcode: string; now?: number }): boolean {
  const match = /^(\d{1,16})\.([\w-]+)\.([\w-]+)$/.exec(token);
  if (!match) return false;
  const [, expiresAt, nonce, signature] = match as unknown as [string, string, string, string];
  if (!sameBytes(signature, sign(`${expiresAt}.${nonce}`, options.secret, options.passcode))) return false;
  return Number(expiresAt) > (options.now ?? Date.now());
}

export function isPasscodeCorrect(candidate: string, passcode: string): boolean {
  return sameBytes(candidate, passcode);
}

/**
 * - "open": a demo without credentials; nothing can be spent, so no login is needed.
 * - "passcode": every API route needs a session.
 * - "unconfigured": real keys but no login configured; the app refuses to work.
 */
export type AccessPolicy = 'open' | 'passcode' | 'unconfigured';

export function accessPolicy(config: ServerConfig): AccessPolicy {
  if (config.auth.passcode && config.auth.secret) return 'passcode';
  const hasRealKey = Boolean(config.keys.claude ?? config.keys.gemini);
  return config.demo && !hasRealKey && !config.auth.passcode ? 'open' : 'unconfigured';
}
