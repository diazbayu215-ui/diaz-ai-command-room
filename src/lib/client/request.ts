import { LIMITS } from '@/config/app';
import type { PublicConfig } from '@/types/api';
import type { AppSettings, DraftFile, Thread, Turn } from '@/types/chat';
import type { AttachmentInput, ContextInput, RunRequest } from '@/types/run';
import { runSettings } from './settings';
import { answerOf, finishedResults } from './turn-state';

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // In slices, because a function call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

async function attachmentOf(file: DraftFile): Promise<AttachmentInput> {
  const { kind, name, mime, blob } = file;
  if (kind === 'text') return { kind, name, mime, text: await blob.text() };
  if (kind === 'pdf') return { kind, name, mime: 'application/pdf', data: await base64Of(blob) };
  return { kind, name, mime: mime as 'image/jpeg' | 'image/png' | 'image/webp', data: await base64Of(blob) };
}

/** Recent turns word for word, plus the summary that already covers the older ones. */
function contextOf(thread: Thread | undefined, earlier: readonly Turn[], preferences: string): ContextInput {
  const covered = new Set(thread?.summary?.coveredTurnIds);
  const turns = earlier
    .filter((turn) => !covered.has(turn.id))
    .map((turn) => ({
      id: turn.id,
      command: turn.command.slice(0, LIMITS.contextTurnChars),
      answer: answerOf(turn.run).slice(0, LIMITS.contextTurnChars),
      at: turn.createdAt,
    }))
    .filter((turn) => turn.answer)
    .slice(-LIMITS.contextTurns);
  return { ...(thread?.summary ? { summary: thread.summary } : {}), turns, preferences, notes: thread?.notes ?? [] };
}

export async function buildRequest(input: {
  turn: Turn;
  thread: Thread | undefined;
  /** Turns of the same conversation before this one, oldest first. */
  earlier: readonly Turn[];
  files: readonly DraftFile[];
  settings: AppSettings;
  config: PublicConfig;
  deepConfirmed: boolean;
}): Promise<RunRequest> {
  const { turn, settings } = input;
  return {
    runId: turn.run.runId,
    threadId: turn.threadId,
    turnId: turn.id,
    command: turn.command,
    mode: turn.mode,
    agent: turn.agent,
    context: contextOf(input.thread, input.earlier, settings.preferences),
    attachments: await Promise.all(input.files.map(attachmentOf)),
    settings: runSettings(settings, input.config),
    prior: finishedResults(turn.run),
    deepConfirmed: input.deepConfirmed,
    limits: settings.limits,
    clientUsage: settings.known,
  };
}
