import 'server-only';
import { logError } from '@/lib/security/log';
import type { AgentId } from '@/types/agents';
import type { ErrorCode, ModelUsage, SafeError } from '@/types/run';
import { isProviderError, ProviderError } from './provider';

export const AGENT_NAMES: Record<AgentId, string> = { claude: 'Claude', gemini: 'Gemini' };
export const KEY_VARIABLES: Record<AgentId, string> = { claude: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY' };

type ProviderErrorCode = Extract<
  ErrorCode,
  | 'AUTH_FAILED'
  | 'QUOTA_EXHAUSTED'
  | 'MODEL_NOT_FOUND'
  | 'TOO_LARGE'
  | 'INVALID_REQUEST'
  | 'RATE_LIMITED'
  | 'OVERLOADED'
  | 'PROVIDER_ERROR'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'REFUSED'
  | 'EMPTY_RESPONSE'
  | 'STOPPED'
  | 'NOT_CONFIGURED'
>;

/** Trying the same request again can help with these; the others need a change first. */
const RETRYABLE: ReadonlySet<ProviderErrorCode> = new Set([
  'RATE_LIMITED',
  'OVERLOADED',
  'PROVIDER_ERROR',
  'NETWORK',
  'TIMEOUT',
  'EMPTY_RESPONSE',
  'STOPPED',
]);

const MESSAGES: Record<ProviderErrorCode, (name: string, key: string) => string> = {
  AUTH_FAILED: (name, key) => `Kunci API ${name} ditolak atau tidak punya izin. Periksa ${key} di server.`,
  QUOTA_EXHAUSTED: (name) => `Saldo atau kuota API ${name} habis. Periksa tagihan di akun penyedianya.`,
  MODEL_NOT_FOUND: (name) => `Model ${name} ini tidak tersedia untuk kunci Anda. Pilih model lain di Pengaturan.`,
  TOO_LARGE: (name) => `Perintah atau lampiran terlalu besar untuk ${name}. Kurangi isinya.`,
  INVALID_REQUEST: (name) => `${name} menolak permintaan ini. Coba model lain; rinciannya ada di log server.`,
  RATE_LIMITED: (name) => `Batas kecepatan API ${name} tercapai. Tunggu sebentar, lalu coba lagi.`,
  OVERLOADED: (name) => `Server ${name} sedang penuh. Coba lagi sebentar lagi.`,
  PROVIDER_ERROR: (name) => `Layanan ${name} sedang bermasalah. Coba lagi.`,
  NETWORK: (name) => `Koneksi ke ${name} terputus. Coba lagi.`,
  TIMEOUT: (name) => `${name} tidak selesai dalam batas waktu. Coba lagi atau turunkan kedalaman analisis.`,
  REFUSED: (name) => `${name} menolak menjawab permintaan ini karena aturan keamanannya.`,
  EMPTY_RESPONSE: (name) => `${name} tidak mengirim jawaban. Coba lagi.`,
  STOPPED: () => 'Dihentikan oleh Diaz.',
  NOT_CONFIGURED: (name, key) => `${name} belum dikonfigurasi. Isi ${key} di server.`,
};

export function providerSafeError(agent: AgentId, code: ProviderErrorCode, message?: string): SafeError {
  return {
    code,
    message: message ?? MESSAGES[code](AGENT_NAMES[agent], KEY_VARIABLES[agent]),
    retryable: RETRYABLE.has(code),
  };
}

const BY_TYPE: Record<string, ProviderErrorCode> = {
  authentication_error: 'AUTH_FAILED',
  permission_error: 'AUTH_FAILED',
  billing_error: 'QUOTA_EXHAUSTED',
  not_found_error: 'MODEL_NOT_FOUND',
  request_too_large: 'TOO_LARGE',
  invalid_request_error: 'INVALID_REQUEST',
  rate_limit_error: 'RATE_LIMITED',
  overloaded_error: 'OVERLOADED',
  api_error: 'PROVIDER_ERROR',
  timeout_error: 'PROVIDER_ERROR',
};

function byStatus(status: number, message: string): ProviderErrorCode {
  // Gemini answers 400 for a wrong key; both providers answer 400 when a prompt is too long.
  if (status === 400 && /api[ _]key/i.test(message)) return 'AUTH_FAILED';
  if (status === 400 && /credit balance/i.test(message)) return 'QUOTA_EXHAUSTED';
  if (status === 413 || (status === 400 && /too (long|large)|exceeds the (maximum|limit)/i.test(message))) return 'TOO_LARGE';
  if (status === 401 || status === 403) return 'AUTH_FAILED';
  if (status === 402) return 'QUOTA_EXHAUSTED';
  if (status === 404) return 'MODEL_NOT_FOUND';
  // A daily or zero quota does not come back within minutes, unlike a per-minute limit.
  if (status === 429) return /limit: 0\b|per ?day/i.test(message) ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED';
  if (status === 503 || status === 529) return 'OVERLOADED';
  return status >= 500 ? 'PROVIDER_ERROR' : 'INVALID_REQUEST';
}

/** Reads the fields both official SDKs put on their errors, without trusting their exact classes. */
interface SdkError {
  status?: unknown;
  type?: unknown;
  message?: unknown;
  headers?: { get?: (name: string) => string | null };
}

function classify(error: unknown): { code: ProviderErrorCode; retryAfterSeconds?: number } {
  const { status, type, message, headers } = (error ?? {}) as SdkError;
  const text = typeof message === 'string' ? message : '';
  let code: ProviderErrorCode;
  if (typeof status === 'number' && status >= 400) code = byStatus(status, text);
  else if (typeof type === 'string' && BY_TYPE[type]) code = BY_TYPE[type];
  // No status and no type: the connection broke before or while the answer was arriving.
  else code = 'NETWORK';

  const wait = Number(headers?.get?.('retry-after') ?? /retry in ([\d.]+)s/i.exec(text)?.[1]);
  return Number.isFinite(wait) && wait > 0 ? { code, retryAfterSeconds: Math.ceil(wait) } : { code };
}

export interface Deadline {
  signal: AbortSignal;
  cause(): 'STOPPED' | 'TIMEOUT' | null;
}

/** Combines the Stop button and the time limit, and remembers which of the two fired. */
export function withDeadline(signal: AbortSignal, timeoutMs: number): Deadline {
  const timeout = AbortSignal.timeout(timeoutMs);
  return {
    signal: AbortSignal.any([signal, timeout]),
    cause: () => (signal.aborted ? 'STOPPED' : timeout.aborted ? 'TIMEOUT' : null),
  };
}

/** Turns whatever an SDK throws into an error that is safe to show, and logs the original. */
export function toProviderError(
  agent: AgentId,
  error: unknown,
  context: { cause?: 'STOPPED' | 'TIMEOUT' | null; usage?: ModelUsage[]; estimated?: boolean } = {},
): ProviderError {
  if (isProviderError(error)) return error;
  const { code, retryAfterSeconds } = context.cause ? { code: context.cause, retryAfterSeconds: undefined } : classify(error);
  if (code !== 'STOPPED') logError(`${AGENT_NAMES[agent]} ${code}`, error);
  const safe = providerSafeError(agent, code);
  if (retryAfterSeconds !== undefined) safe.retryAfterSeconds = retryAfterSeconds;
  return new ProviderError(safe, context.usage, context.estimated, { cause: error });
}
