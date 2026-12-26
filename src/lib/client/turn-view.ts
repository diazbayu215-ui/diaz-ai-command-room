import { MEMBERS, stepTitle } from '@/config/members';
import { stagesOf } from '@/lib/orchestrator/plan';
import type { StepView, TurnRun, TurnStatus } from '@/types/chat';
import type { StepId } from '@/types/run';
import type { TurnConnection } from './room-store';

/** Puts what the server reported into words. Every text here has a real event behind it. */

const WORK: Record<StepId, string> = {
  context: 'Meringkas percakapan',
  brief: 'Memahami tugas',
  'claude.answer': 'Menulis jawaban',
  'gemini.answer': 'Menulis jawaban',
  'claude.analysis': 'Menganalisis',
  'gemini.analysis': 'Menganalisis',
  'gemini.critique': 'Mereview proposal Claude',
  'claude.response': 'Menanggapi kritik',
  'claude.final': 'Menyusun jawaban akhir',
};

/** Their name says more than "thinking" would. */
const NAMED_WORK: ReadonlySet<StepId> = new Set(['context', 'brief', 'gemini.critique', 'claude.response', 'claude.final']);

export type StepLook = StepView['status'] | 'stopped';

/** Stop is what Diaz wanted, so a stopped step must not look like a failure. */
export function lookOf(view: StepView): StepLook {
  return view.status === 'failed' && view.error?.code === 'STOPPED' ? 'stopped' : view.status;
}

export interface Activity {
  label: string;
  detail?: string;
}

export function activityOf(view: StepView): Activity {
  if (view.status === 'done') return { label: 'Selesai' };
  if (view.status === 'failed') return { label: lookOf(view) === 'stopped' ? 'Dihentikan' : 'Gagal' };
  if (!view.phase) return { label: 'Menunggu respons' };
  const label =
    view.phase === 'searching' ? 'Mencari di web' : view.phase === 'thinking' && !NAMED_WORK.has(view.step) ? 'Berpikir' : WORK[view.step];
  return view.detail ? { label, detail: view.detail } : { label };
}

const OUTCOMES: Record<Exclude<TurnStatus, 'running'>, string> = {
  completed: 'Selesai',
  partial: 'Selesai sebagian',
  failed: 'Gagal',
  stopped: 'Dihentikan',
  interrupted: 'Terputus',
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** One line about the whole command: who is doing what right now, or how it ended. */
export function progressText(run: TurnRun, connection?: TurnConnection): string {
  if (run.status !== 'running') return OUTCOMES[run.status];
  if (connection === 'sending') return 'Mengirim perintah';
  if (connection === 'reconnecting') return 'Koneksi terputus, menyambung lagi';
  if (connection === 'stopping') return 'Menghentikan';

  const busy = new Map<string, string[]>();
  for (const view of Object.values(run.steps)) {
    if (view.status !== 'running') continue;
    if (view.owner === 'system') return WORK[view.step];
    const { label } = activityOf(view);
    busy.set(label, [...(busy.get(label) ?? []), MEMBERS[view.owner].name]);
  }
  if (busy.size === 0) return 'Menyiapkan langkah berikutnya';
  return [...busy].map(([label, names]) => `${names.join(' dan ')}: ${lowerFirst(label)}`).join('. ');
}

export interface OutcomeNotice {
  tone: 'info' | 'warn' | 'bad';
  title: string;
  text: string;
  /** Label of the button that repeats or continues the work. */
  action: string;
}

const KEPT = 'Langkah yang sudah selesai tetap tersimpan dan tidak dibayar dua kali.';

/** What Diaz has to know when a command did not go as planned. Null when everything is fine. */
export function outcomeNotice(run: TurnRun): OutcomeNotice | null {
  if (run.status === 'running' || run.status === 'completed') return null;
  const failed = Object.values(run.steps).filter((view) => view.status === 'failed');
  const reasons = [...new Set([...failed.map((view) => view.error?.message), run.error?.message].filter(Boolean))].join(' ');

  if (run.status === 'stopped') return { tone: 'info', title: 'Dihentikan', text: KEPT, action: 'Lanjutkan' };
  if (run.status === 'interrupted') {
    return { tone: 'warn', title: 'Proses terputus', text: run.error?.message ?? KEPT, action: 'Lanjutkan' };
  }
  if (run.status === 'failed') {
    const title = failed.length > 0 ? 'Tidak ada jawaban' : 'Perintah tidak dijalankan';
    return { tone: 'bad', title, text: reasons || KEPT, action: 'Coba lagi' };
  }

  const [absent] = run.missing;
  if (absent) {
    const present = absent === 'claude' ? 'gemini' : 'claude';
    return {
      tone: 'warn',
      title: `${MEMBERS[absent].name} gagal, jadi tidak ada kolaborasi`,
      text: `${reasons} Yang tampil hanya hasil ${MEMBERS[present].name}, bukan jawaban gabungan.`.trim(),
      action: `Coba lagi ${MEMBERS[absent].name}`,
    };
  }
  const step = failed.at(-1)?.step;
  return {
    tone: 'warn',
    title: step ? `${stepTitle(step, run.mode)} gagal dibuat` : 'Belum selesai',
    text: `${reasons} ${KEPT}`.trim(),
    action: 'Ulangi langkah ini',
  };
}

/** Time spent on the answer. Steps that ran side by side count once. */
export function workingMs(run: TurnRun): number {
  const durations = stagesOf(run.plan).map((stage) => Math.max(...stage.map((step) => run.steps[step]?.result?.durationMs ?? 0)));
  return durations.reduce((sum, duration) => sum + duration, 0);
}
