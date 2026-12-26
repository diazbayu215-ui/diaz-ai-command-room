import type { AppSettings } from '@/types/chat';
import type { ApiErrorBody, DeepConfirmation, ProviderStatus, UsageReport } from '@/types/api';
import type { RunRequest, SafeError } from '@/types/run';

/** The server answered and said no, in words that can be shown to Diaz. */
export class ApiFailure extends Error {
  override readonly name = 'ApiFailure';
  constructor(
    readonly safe: SafeError,
    readonly status: number,
    readonly confirmation?: DeepConfirmation,
  ) {
    super(safe.message);
  }
}

export const OFFLINE: SafeError = {
  code: 'NETWORK',
  message: 'Server aplikasi tidak dapat dihubungi. Periksa koneksi internet, lalu coba lagi.',
  retryable: true,
};

async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, { cache: 'no-store', credentials: 'same-origin', ...init });
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as Partial<ApiErrorBody> | null;
  if (body?.error?.code) throw new ApiFailure(body.error, response.status, body.confirmation);
  // An error page of a proxy or host says nothing about the command, so it counts as a bad connection.
  throw new TypeError(`HTTP ${response.status}`);
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

function query(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined && value !== '') params.set(name, String(value));
  return params.toString();
}

export type StopAnswer = 'stopping' | 'finished' | 'requested' | 'unknown';

/** Every request the app makes. All of them go to its own server, never to an AI provider. */
export const roomApi = {
  startRun: (request: RunRequest, signal: AbortSignal) => ask('/api/runs', { ...json(request), signal }),

  resumeRun: (runId: string, after: number, signal: AbortSignal) => ask(`/api/runs?${query({ id: runId, after })}`, { signal }),

  async stopRun(runId: string): Promise<StopAnswer> {
    try {
      const response = await ask(`/api/runs?${query({ id: runId })}`, { method: 'DELETE' });
      return ((await response.json()) as { state: StopAnswer }).state;
    } catch (error) {
      if (error instanceof ApiFailure && error.safe.code === 'RUN_NOT_FOUND') return 'unknown';
      throw error;
    }
  },

  async readStatus(models: AppSettings['models'], refresh: boolean): Promise<ProviderStatus[]> {
    const response = await ask(
      `/api/status?${query({ claude: models.claudeMain, gemini: models.geminiMain, refresh: refresh ? 1 : undefined })}`,
    );
    return ((await response.json()) as { providers: ProviderStatus[] }).providers;
  },

  async readUsage({ limits, known }: Pick<AppSettings, 'limits' | 'known'>): Promise<UsageReport> {
    return (await (await ask(`/api/usage?${query({ ...limits, ...known })}`)).json()) as UsageReport;
  },

  signIn: (passcode: string) => ask('/api/auth/login', json({ passcode })),

  signOut: () => ask('/api/auth/login', { method: 'DELETE' }),
};

export type RoomApi = typeof roomApi;
