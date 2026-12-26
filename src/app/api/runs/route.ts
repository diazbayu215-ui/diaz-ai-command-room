import { after } from 'next/server';
import { LIMITS } from '@/config/app';
import { prepareRun } from '@/lib/orchestrator/engine';
import { readJsonBody } from '@/lib/security/request-guard';
import { eventStream } from '@/lib/server/event-stream';
import { apiRoute, errorResponse, jsonResponse } from '@/lib/server/http';
import { parseRunRequest } from '@/lib/server/run-schema';
import type { SafeError } from '@/types/run';

/** Upper limit on hosts that cut requests off; MAX_RUN_SECONDS hands over before that. */
export const maxDuration = 300;

const NOT_FOUND: SafeError = {
  code: 'RUN_NOT_FOUND',
  message: 'Server tidak lagi mengenal proses ini. Mungkin sudah lama selesai atau servernya baru dimulai ulang.',
  retryable: false,
};

const busy = (limit: number): SafeError => ({
  code: 'TOO_MANY_RUNS',
  message: `Masih ada ${limit} perintah yang berjalan. Tunggu selesai atau hentikan salah satunya.`,
  retryable: true,
});

/** Starts a command and streams its progress. */
export const POST = apiRoute(async (request, runtime) => {
  const { config, runs, limiters } = runtime;
  const body = await readJsonBody(request, LIMITS.requestBytes);
  if (!body.ok) {
    return errorResponse(
      body.reason === 'too_large'
        ? { code: 'TOO_LARGE', message: 'Perintah dan lampirannya terlalu besar. Kurangi lampirannya.', retryable: false }
        : { code: 'INVALID_REQUEST', message: 'Permintaan bukan JSON yang sah.', retryable: false },
    );
  }
  const parsed = parseRunRequest(body.value);
  if (!parsed.ok) return errorResponse(parsed.error);
  const { runId } = parsed.request;

  // The same request twice must not be paid twice.
  const known = runs.get(runId);
  if (known) return eventStream(known, 0);

  const limit = config.rateLimit.concurrentRuns;
  if (runs.active >= limit) return errorResponse(busy(limit));
  const rate = limiters.runs.take('owner');
  if (!rate.allowed) {
    return errorResponse({
      code: 'TOO_MANY_REQUESTS',
      message: `Terlalu banyak perintah dalam satu menit. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
      retryable: true,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const prepared = await prepareRun(parsed.request, runtime);
  if (!prepared.ok) return errorResponse(prepared.error, prepared.confirmation ? { confirmation: prepared.confirmation } : {});

  // Another request may have arrived while this one was being prepared.
  const twin = runs.get(runId);
  if (twin || runs.active >= limit) {
    prepared.abandon();
    return twin ? eventStream(twin, 0) : errorResponse(busy(limit));
  }
  const run = runs.start(runId, prepared.execute);
  // Keeps serverless hosts awake when the phone loses its connection halfway.
  after(() => run.finished);
  return eventStream(run, 0);
});

/** Picks up a running or recently finished command after a lost connection. */
export const GET = apiRoute(async (request, { runs }) => {
  const query = new URL(request.url).searchParams;
  const run = runs.get(query.get('id') ?? '');
  const position = Number(query.get('after') ?? 0);
  return run ? eventStream(run, Number.isSafeInteger(position) && position > 0 ? position : 0) : errorResponse(NOT_FOUND);
});

/** Stop Generation. */
export const DELETE = apiRoute(async (request, { runs, sharedStop }) => {
  const runId = new URL(request.url).searchParams.get('id') ?? '';
  const state = runs.stop(runId);
  if (state === 'unknown') {
    if (!sharedStop || !/^[\w-]{1,64}$/.test(runId)) return errorResponse(NOT_FOUND);
    // It may be working on another instance, which checks this signal every two seconds.
    await sharedStop.raise(runId);
    return jsonResponse({ state: 'requested' }, { status: 202 });
  }
  return jsonResponse({ state }, { status: state === 'stopping' ? 202 : 200 });
});
