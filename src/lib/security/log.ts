import 'server-only';

const HIDDEN = '[disembunyikan]';

const SECRET_VARIABLES = [
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'APP_PASSCODE',
  'SESSION_SECRET',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_TOKEN',
] as const;

const SECRET_PATTERNS = [
  /sk-ant-[\w-]+/g,
  /AIza[\w-]{20,}/g,
  /AQ\.[\w-]{20,}/g,
  /(bearer\s+)[\w.~+/=-]{8,}/gi,
  /([?&](?:key|token|api_key)=)[^&\s]+/gi,
];

/** Removes credentials from text that is about to be logged. */
export function redact(text: string): string {
  let safe = text;
  for (const name of SECRET_VARIABLES) {
    const value = process.env[name]?.trim();
    if (value && value.length >= 6) safe = safe.replaceAll(value, HIDDEN);
  }
  for (const pattern of SECRET_PATTERNS) {
    safe = safe.replace(pattern, (_match, prefix: unknown) => (typeof prefix === 'string' ? `${prefix}${HIDDEN}` : HIDDEN));
  }
  return safe;
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return typeof error === 'string' ? error : 'unknown error';
  const { status, code } = error as { status?: unknown; code?: unknown };
  // Only these fields: provider errors also carry request headers and prompt text.
  return [error.name, status, code, error.message.slice(0, 300)].filter((part) => part !== undefined && part !== '').join(' ');
}

/** The only place on the server that writes errors to the log. */
export function logError(where: string, error: unknown): void {
  console.error(redact(`[diaz-room] ${where}: ${describe(error)}`));
}

export function logInfo(message: string): void {
  console.info(redact(`[diaz-room] ${message}`));
}
