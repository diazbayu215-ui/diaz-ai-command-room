import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '@/proxy';

const visit = (url = 'http://room.test/') => {
  const response = proxy(new NextRequest(url));
  const policy = response.headers.get('content-security-policy')!;
  return { response, policy, nonce: /'nonce-([^']+)'/.exec(policy)?.[1] };
};

describe('proxy', () => {
  it('allows only scripts of the app itself, with a new nonce for every visit', () => {
    const [first, second] = [visit(), visit()];
    expect(first.nonce).toMatch(/^[A-Za-z0-9+/=]{22,}$/);
    expect(first.nonce).not.toBe(second.nonce);
    const scripts = /script-src ([^;]+)/.exec(first.policy)![1]!;
    expect(scripts).toBe(`'self' 'nonce-${first.nonce}' 'strict-dynamic'`);
    for (const rule of ["default-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"]) {
      expect(first.policy).toContain(rule);
    }
  });

  it('hands the policy to the page, so Next.js can sign its own scripts', () => {
    const { response, policy } = visit();
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
  });

  it('upgrades to https only where the app is served over https', () => {
    expect(visit().policy).not.toContain('upgrade-insecure-requests');
    expect(visit('https://room.test/').policy).toContain('upgrade-insecure-requests');
  });
});
