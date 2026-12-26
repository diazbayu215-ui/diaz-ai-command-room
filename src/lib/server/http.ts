import 'server-only';
import { ConfigError } from '@/config/env';
import { logError } from '@/lib/security/log';
import { isSameOrigin } from '@/lib/security/request-guard';
import { SESSION_COOKIE, verifySessionToken } from '@/lib/security/session';
import type { ApiErrorBody } from '@/types/api';
import type { ErrorCode, SafeError } from '@/types/run';
import { getRuntime, type Runtime } from './runtime';

const STATUS: Partial<Record<ErrorCode, number>> = {
  INVALID_REQUEST: 400,
  MODEL_NOT_FOUND: 400,
  AUTH_REQUIRED: 401,
  WRONG_PASSCODE: 401,
  BUDGET_EXCEEDED: 402,
  FORBIDDEN_ORIGIN: 403,
  RUN_NOT_FOUND: 404,
  NOT_CONFIGURED: 409,
  UNPRICED_MODEL: 409,
  DEEP_CONFIRMATION_REQUIRED: 409,
  TOO_LARGE: 413,
  TOO_MANY_REQUESTS: 429,
  TOO_MANY_RUNS: 429,
  AUTH_NOT_CONFIGURED: 503,
};

export function jsonResponse(value: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('cache-control', 'no-store');
  return Response.json(value, { ...init, headers });
}

export function errorResponse(error: SafeError, extra: Omit<ApiErrorBody, 'error'> = {}): Response {
  const body: ApiErrorBody = { error, ...extra };
  return jsonResponse(body, {
    status: STATUS[error.code] ?? 500,
    headers: error.retryAfterSeconds === undefined ? {} : { 'retry-after': String(error.retryAfterSeconds) },
  });
}

export function hasSession(cookieHeader: string | null, runtime: Runtime): boolean {
  if (runtime.policy === 'open') return true;
  const { passcode, secret } = runtime.config.auth;
  const token = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookieHeader ?? '')?.[1];
  return Boolean(token && passcode && secret && verifySessionToken(token, { passcode, secret }));
}

function refusal(request: Request, runtime: Runtime, needsSession: boolean): SafeError | null {
  if (request.method !== 'GET' && !isSameOrigin(request, runtime.config.appOrigin)) {
    return { code: 'FORBIDDEN_ORIGIN', message: 'Permintaan ini tidak datang dari aplikasi. Buka aplikasi langsung di alamatnya.', retryable: false };
  }
  if (runtime.policy === 'unconfigured') {
    return {
      code: 'AUTH_NOT_CONFIGURED',
      message: 'Aplikasi dikunci karena APP_PASSCODE dan SESSION_SECRET belum diisi di server.',
      retryable: false,
    };
  }
  if (needsSession && !hasSession(request.headers.get('cookie'), runtime)) {
    return { code: 'AUTH_REQUIRED', message: 'Sesi berakhir. Masuk lagi dengan kode akses.', retryable: false };
  }
  return null;
}

type Handler = (request: Request, runtime: Runtime) => Promise<Response>;

/** Every API route goes through here: configuration, origin and session are checked before anything else. */
export function apiRoute(handler: Handler, options: { needsSession: boolean } = { needsSession: true }): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      const runtime = getRuntime();
      const refused = refusal(request, runtime, options.needsSession);
      return refused ? errorResponse(refused) : await handler(request, runtime);
    } catch (error) {
      logError(`${request.method} ${new URL(request.url).pathname}`, error);
      return error instanceof ConfigError
        ? errorResponse({ code: 'CONFIG_INVALID', message: `Pengaturan server salah. ${error.message}.`, retryable: false })
        : errorResponse({ code: 'INTERNAL', message: 'Terjadi kesalahan di server. Rinciannya ada di log server.', retryable: true });
    }
  };
}
