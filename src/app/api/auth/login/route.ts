import { clientKey, readJsonBody } from '@/lib/security/request-guard';
import { createSessionToken, isPasscodeCorrect, SESSION_COOKIE } from '@/lib/security/session';
import { apiRoute, errorResponse, jsonResponse } from '@/lib/server/http';

function cookie(request: Request, value: string, maxAgeSeconds: number): string {
  const secure = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' || new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export const POST = apiRoute(
  async (request, { config, limiters }) => {
    const { passcode, secret, sessionDays } = config.auth;
    if (!passcode || !secret) return jsonResponse({ ok: true });

    const client = clientKey(request);
    for (const [limiter, key] of [[limiters.login, client], [limiters.allLogins, 'all']] as const) {
      const rate = limiter.take(key);
      if (!rate.allowed) {
        return errorResponse({
          code: 'TOO_MANY_REQUESTS',
          message: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(rate.retryAfterSeconds / 60)} menit.`,
          retryable: true,
          retryAfterSeconds: rate.retryAfterSeconds,
        });
      }
    }

    const body = await readJsonBody(request, 2_000);
    const candidate = body.ok ? (body.value as { passcode?: unknown } | null)?.passcode : undefined;
    // APP_PASSCODE is read without the spaces around it, so the ones pasted along with the code do not count either.
    if (typeof candidate !== 'string' || !isPasscodeCorrect(candidate.trim(), passcode)) {
      return errorResponse({ code: 'WRONG_PASSCODE', message: 'Kode akses salah.', retryable: true });
    }
    limiters.login.reset(client);
    const token = createSessionToken({ secret, passcode, days: sessionDays });
    return jsonResponse({ ok: true }, { headers: { 'set-cookie': cookie(request, token, sessionDays * 86_400) } });
  },
  { needsSession: false },
);

export const DELETE = apiRoute(async (request) => jsonResponse({ ok: true }, { headers: { 'set-cookie': cookie(request, '', 0) } }), {
  needsSession: false,
});
