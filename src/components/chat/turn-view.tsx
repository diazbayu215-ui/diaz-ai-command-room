'use client';

import { ChevronDown, FileText, Hand, Image as ImageIcon, RotateCcw } from 'lucide-react';
import { memo, useState } from 'react';
import { useRoom, useRoomState } from '@/components/room-context';
import { Button } from '@/components/ui/button';
import { MODES } from '@/config/members';
import { detectSensitiveActions } from '@/lib/security/sensitive-actions';
import { outcomeNotice, progressText } from '@/lib/client/turn-view';
import { formatWhen } from '@/lib/format';
import type { Turn } from '@/types/chat';
import type { StepId } from '@/types/run';
import { DissentList, FinalAnswer } from './final-answer';
import { RunRail } from './run-rail';
import { StepMessage } from './step-message';
import { TaskBrief } from './task-brief';
import { TurnDetails } from './turn-details';

function CommandBubble({ turn }: { turn: Turn }) {
  return (
    <div className="ml-auto w-fit max-w-[88%] space-y-1.5 sm:max-w-2xl">
      <div className="space-y-2 rounded-2xl rounded-br-md bg-final px-4 py-2.5 text-on-final">
        <p className="whitespace-pre-wrap text-body wrap-anywhere">{turn.command}</p>
        {turn.files.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {turn.files.map((file) => (
              <li key={file.id} className="flex items-center gap-1.5">
                {file.kind === 'image' ? <ImageIcon size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
                <span className="wrap-anywhere">{file.name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-right text-xs text-faint">
        Diaz · {MODES[turn.run.mode].label} · <time dateTime={turn.createdAt}>{formatWhen(turn.createdAt)}</time>
      </p>
    </div>
  );
}

/** The app has no tool for real actions; this makes sure nobody waits for one. */
function HumanHands({ actions }: { actions: readonly string[] }) {
  if (actions.length === 0) return null;
  return (
    <p className="flex gap-2.5 rounded-xl border border-line px-4 py-3 text-sm">
      <Hand size={17} className="mt-0.5 shrink-0 text-warn" aria-hidden />
      <span>
        {actions.join(', ')}: aplikasi ini hanya menyusun draf. Tindakan sebenarnya tetap Anda putuskan dan lakukan sendiri.
      </span>
    </p>
  );
}

const TONES = { info: 'border-line', warn: 'border-warn', bad: 'border-bad' } as const;

function Outcome({ turn }: { turn: Turn }) {
  const { store } = useRoom();
  const notice = outcomeNotice(turn.run);
  if (!notice) return null;
  return (
    <section role="group" aria-label={notice.title} className={`space-y-3 rounded-2xl border px-4 py-3.5 ${TONES[notice.tone]}`}>
      <div className="space-y-1">
        <h3 className="font-semibold">{notice.title}</h3>
        <p className="text-body text-muted wrap-anywhere">{notice.text}</p>
      </div>
      <Button onClick={() => void store.continueTurn(turn.id)}>
        <RotateCcw size={16} aria-hidden />
        {notice.action}
      </Button>
    </section>
  );
}

/** One command of Diaz and everything the agents made of it. */
export const TurnView = memo(function TurnView({ turn, following }: { turn: Turn; following: boolean }) {
  const { run } = turn;
  const connection = useRoomState((state) => state.connections[turn.id]);
  const [briefOpen, setBriefOpen] = useState(false);

  // Once the final answer starts, the texts it is made of step back. Not while Diaz is reading them, though.
  const finalStarted = run.steps['claude.final'] !== undefined;
  const [sawFinal, setSawFinal] = useState(finalStarted);
  const [folded, setFolded] = useState(finalStarted);
  if (finalStarted && !sawFinal) {
    setSawFinal(true);
    setFolded(following);
  }

  const message = (step: StepId) => {
    const view = run.steps[step];
    return view && <StepMessage key={step} view={view} mode={run.mode} demo={run.demo} foldable={folded} />;
  };
  const brief = run.steps.brief?.result;
  const final = run.steps['claude.final'];
  const actions = [...new Set([...detectSensitiveActions(turn.command), ...(brief?.brief?.sensitiveActions ?? [])])];
  const both = run.steps['claude.analysis'] && run.steps['gemini.analysis'];

  return (
    <article aria-label={`Perintah ${formatWhen(turn.createdAt)}`} className="space-y-3">
      <CommandBubble turn={turn} />

      <div data-anchor className="flex min-h-11 flex-wrap items-center gap-x-3 px-1 text-sm">
        <RunRail run={run} />
        <p role="status" className="min-w-0 flex-1 text-muted">
          {progressText(run, connection)}
        </p>
        {brief?.brief && (
          <button
            type="button"
            aria-expanded={briefOpen}
            onClick={() => setBriefOpen(!briefOpen)}
            className="flex min-h-11 items-center gap-1 rounded-lg text-muted hover:text-text"
          >
            Pemahaman tugas
            <ChevronDown size={16} className={briefOpen ? 'rotate-180' : ''} aria-hidden />
          </button>
        )}
      </div>
      {run.routingReason && <p className="px-1 text-sm text-muted">{run.routingReason}</p>}
      {briefOpen && brief && <TaskBrief result={brief} />}
      <HumanHands actions={actions} />

      {message('claude.answer')}
      {message('gemini.answer')}
      <div className={`grid gap-3 empty:hidden ${both ? 'lg:grid-cols-2' : ''}`}>
        {message('claude.analysis')}
        {message('gemini.analysis')}
      </div>
      {message('gemini.critique')}
      {message('claude.response')}
      {final && <FinalAnswer view={final} demo={run.demo} />}
      {final?.result && <DissentList items={final.result.dissent} deep={run.mode === 'deep'} demo={run.demo} />}
      <Outcome turn={turn} />
      {run.status !== 'running' && <TurnDetails run={run} />}
    </article>
  );
});
