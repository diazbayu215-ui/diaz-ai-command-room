import 'server-only';
import { z } from 'zod';
import { LIMITS } from '@/config/app';
import type { AttachmentInput, RunRequest, SafeError } from '@/types/run';

const id = z.string().regex(/^[\w-]{1,64}$/);
const shortText = z.string().max(300);
const amount = z.number().nonnegative().max(1e9);
const list = (max: number) => z.array(z.string().max(2_000)).max(max);
const modelId = z.string().min(1).max(200);

const attachment = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('image'),
    name: shortText,
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    data: z.string(),
  }),
  z.object({ kind: z.literal('pdf'), name: shortText, mime: z.literal('application/pdf'), data: z.string() }),
  z.object({
    kind: z.literal('text'),
    name: shortText,
    mime: shortText,
    text: z.string().max(LIMITS.textAttachmentChars, 'Lampiran teks terlalu panjang.'),
  }),
]);

const usage = z.object({
  input: amount,
  cachedInput: amount,
  cacheWrite: amount,
  output: amount,
  reasoning: amount,
  searches: amount,
  costUsd: amount,
  priced: z.boolean(),
  estimated: z.boolean(),
});

const brief = z.object({
  goal: z.string().max(2_000),
  context: list(20),
  constraints: list(20),
  expectedOutput: z.string().max(2_000),
  complexity: z.enum(['sederhana', 'sedang', 'kompleks']),
  workItems: list(20),
  claudeSpecialist: shortText,
  geminiSpecialist: shortText,
  needsSearch: z.boolean(),
  sensitiveActions: list(20),
  origin: z.enum(['model', 'heuristic']),
});

const priorResult = z.object({
  step: z.enum([
    'context',
    'brief',
    'claude.answer',
    'gemini.answer',
    'claude.analysis',
    'gemini.analysis',
    'gemini.critique',
    'claude.response',
    'claude.final',
  ]),
  owner: z.enum(['claude', 'gemini', 'system']),
  text: z.string().max(LIMITS.stepTextChars),
  model: z.string().max(200),
  requestedModel: z.string().max(200),
  demo: z.boolean(),
  startedAt: shortText,
  durationMs: z.number().nonnegative(),
  finish: z.enum(['complete', 'truncated']),
  usage,
  sources: z.array(z.object({ title: z.string().max(2_000), url: z.string().max(4_000) })).max(200),
  searchQueries: list(200),
  notices: list(20),
  brief: brief.optional(),
});

const agentPair = <T extends z.ZodType>(schema: T) => z.object({ claude: schema, gemini: schema });

const runRequest = z.object({
  runId: id,
  threadId: id,
  turnId: id,
  command: z
    .string()
    .trim()
    .min(1, 'Tulis perintahnya dulu.')
    .max(LIMITS.commandChars, `Perintah terlalu panjang, maksimal ${LIMITS.commandChars.toLocaleString('id-ID')} karakter.`),
  mode: z.enum(['quick', 'team', 'deep', 'single']),
  agent: z.enum(['claude', 'gemini', 'auto']),
  context: z.object({
    summary: z
      .object({ text: z.string().max(20_000), coveredTurnIds: z.array(id).max(5_000), updatedAt: shortText })
      .optional(),
    turns: z
      .array(
        z.object({
          id,
          command: z.string().max(LIMITS.contextTurnChars),
          answer: z.string().max(LIMITS.contextTurnChars),
          at: shortText,
        }),
      )
      .max(LIMITS.contextTurns),
    preferences: z.string().max(LIMITS.preferenceChars),
    notes: z.array(z.string().max(LIMITS.noteChars)).max(LIMITS.notes),
  }),
  attachments: z.array(attachment).max(LIMITS.attachments, `Lampiran maksimal ${LIMITS.attachments} file.`),
  settings: z.object({
    models: z.object({ claudeMain: modelId, claudeFast: modelId, geminiMain: modelId, geminiFast: modelId }),
    effort: z.enum(['low', 'medium', 'high', 'auto']),
    search: z.enum(['auto', 'on', 'off']),
    maxOutputTokens: z.object({
      claude: z.number().int().min(1_024).max(128_000),
      gemini: z.number().int().min(1_024).max(65_536),
    }),
    instructions: agentPair(z.string().max(LIMITS.instructionChars)),
  }),
  prior: z.array(priorResult).max(9),
  deepConfirmed: z.boolean(),
  limits: z.object({ dailyUsd: amount.optional(), monthlyUsd: amount.optional() }),
  clientUsage: z.object({ day: shortText, dayUsd: amount, month: shortText, monthUsd: amount }),
});

const invalid = (message: string): SafeError => ({ code: 'INVALID_REQUEST', message, retryable: false });

const FILE_NAMES: Record<string, string> = {
  'image/jpeg': 'gambar JPEG',
  'image/png': 'gambar PNG',
  'image/webp': 'gambar WebP',
  'application/pdf': 'PDF',
};

/** Looks at the first bytes, because the name and type of an upload prove nothing. */
function matchesType(data: string, mime: string): boolean {
  if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  const head = Buffer.from(data.slice(0, 1_400), 'base64');
  const ascii = head.toString('latin1');
  switch (mime) {
    case 'image/jpeg':
      return ascii.startsWith('\xff\xd8\xff');
    case 'image/png':
      return ascii.startsWith('\x89PNG\r\n\x1a\n');
    case 'image/webp':
      return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
    case 'application/pdf':
      return ascii.includes('%PDF-');
    default:
      return false;
  }
}

const sizeOf = (file: AttachmentInput): number =>
  file.kind === 'text' ? Buffer.byteLength(file.text) : Math.floor((file.data.length * 3) / 4);

export function parseRunRequest(value: unknown): { ok: true; request: RunRequest } | { ok: false; error: SafeError } {
  const parsed = runRequest.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // Our own messages are written for Diaz; anything else points to a mismatch between app and server.
    const own = issue && /^(Tulis|Perintah|Lampiran) /.test(issue.message);
    return {
      ok: false,
      error: invalid(own ? issue.message : `Permintaan tidak sesuai format${issue?.path.length ? ` (${issue.path.join('.')})` : ''}. Muat ulang aplikasi.`),
    };
  }
  const request: RunRequest = parsed.data;
  for (const file of request.attachments) {
    if (file.kind !== 'text' && !matchesType(file.data, file.mime)) {
      return { ok: false, error: invalid(`Isi “${file.name}” bukan ${FILE_NAMES[file.mime]} yang sah.`) };
    }
  }
  if (request.attachments.reduce((sum, file) => sum + sizeOf(file), 0) > LIMITS.attachmentBytes) {
    return {
      ok: false,
      error: { code: 'TOO_LARGE', message: `Total lampiran melebihi ${LIMITS.attachmentBytes / 1e6} MB.`, retryable: false },
    };
  }
  return { ok: true, request };
}
