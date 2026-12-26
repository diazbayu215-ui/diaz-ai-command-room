import { APP_NAME } from '@/config/app';
import { MEMBERS, MODES, stepTitle } from '@/config/members';
import type { Thread, Turn } from '@/types/chat';
import type { StepId, StepResult } from '@/types/run';

export type ExportFormat = 'markdown' | 'json';

export interface ExportedFile {
  name: string;
  mime: string;
  content: string;
}

const DATE = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

/** Order in which the work reads naturally. */
const VISIBLE_STEPS: readonly StepId[] = [
  'claude.answer',
  'gemini.answer',
  'claude.analysis',
  'gemini.analysis',
  'gemini.critique',
  'claude.response',
  'claude.final',
];

function fileName(title: string): string {
  const slug = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'percakapan';
}

function renderResult(result: StepResult, turn: Turn): string {
  const { owner, step } = result;
  const author = owner === 'system' ? 'Sistem' : `${MEMBERS[owner].name}, ${MEMBERS[owner].role}`;
  const parts = [`### ${stepTitle(step, turn.run.mode)}: ${author} (${result.model})`, result.text];
  if (result.sources.length > 0) parts.push(`Sumber:\n${result.sources.map((source) => `- [${source.title}](${source.url})`).join('\n')}`);
  if (result.dissent?.length) {
    parts.push(
      `#### Perbedaan pendapat yang belum selesai\n${result.dissent
        .map((item) => `- **${item.topic}**\n  - Claude: ${item.claude}\n  - Gemini: ${item.gemini}\n  - Perlu diputuskan: ${item.consequence}`)
        .join('\n')}`,
    );
  }
  return parts.join('\n\n');
}

function renderTurn(turn: Turn): string {
  const { run } = turn;
  const parts = [`## Diaz, ${DATE.format(new Date(turn.createdAt))} (${MODES[run.mode].label})`, turn.command];
  if (turn.files.length > 0) parts.push(`Lampiran: ${turn.files.map((file) => file.name).join(', ')}`);
  if (run.demo) parts.push('> **DEMO.** Teks di bawah ini contoh, bukan jawaban AI.');
  for (const step of VISIBLE_STEPS) {
    const view = run.steps[step];
    if (view?.result) parts.push(renderResult(view.result, turn));
    else if (view?.error) parts.push(`### ${stepTitle(step, run.mode)}: gagal\n\n${view.error.message}`);
  }
  return parts.join('\n\n');
}

export function exportThread(thread: Thread, turns: readonly Turn[], format: ExportFormat, now: Date): ExportedFile {
  const name = fileName(thread.title);
  if (format === 'json') {
    return {
      name: `${name}.json`,
      mime: 'application/json;charset=utf-8',
      content: JSON.stringify({ format: 'diaz-room', version: 1, exportedAt: now.toISOString(), thread, turns }, null, 2),
    };
  }
  const notes = thread.notes.length > 0 ? [`Catatan sesi:\n${thread.notes.map((note) => `- ${note}`).join('\n')}`] : [];
  return {
    name: `${name}.md`,
    mime: 'text/markdown;charset=utf-8',
    content: [`# ${thread.title}`, `Diekspor dari ${APP_NAME} pada ${DATE.format(now)}.`, ...notes, ...turns.map(renderTurn)].join('\n\n') + '\n',
  };
}
