import 'server-only';

/** Blocks requests that another website makes in the owner's browser (CSRF). */
export function isSameOrigin(request: Request, appOrigin: string | null): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return request.headers.get('sec-fetch-site') === 'same-origin';
  if (!URL.canParse(origin)) return false;
  if (appOrigin) return new URL(origin).origin === appOrigin;
  const host = request.headers.get('host');
  return host !== null && new URL(origin).host === host;
}

export type JsonBody = { ok: true; value: unknown } | { ok: false; reason: 'too_large' | 'not_json' };

/** Reads at most `maxBytes`, counting what really arrives instead of trusting Content-Length. */
export async function readJsonBody(request: Request, maxBytes: number): Promise<JsonBody> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return { ok: false, reason: 'not_json' };
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, reason: 'not_json' };
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      return { ok: false, reason: 'too_large' };
    }
    chunks.push(value);
  }
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { ok: false, reason: 'not_json' };
  }
}

/** Each proxy appends the address it saw, so only the last entry is beyond the client's control. */
export function clientKey(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local';
}
