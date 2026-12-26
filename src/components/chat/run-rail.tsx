import type { AgentId } from '@/types/agents';
import { lookOf, type StepLook } from '@/lib/client/turn-view';
import type { TurnRun } from '@/types/chat';
import type { StepId } from '@/types/run';

type RailStatus = StepLook | 'waiting';
type Tone = AgentId | 'final' | 'muted';

const STROKES: Record<Tone, string> = { claude: 'stroke-claude', gemini: 'stroke-gemini', final: 'stroke-final', muted: 'stroke-faint' };

function Beam({ path, tone, status }: { path: string; tone: Tone; status: RailStatus }) {
  const look = {
    waiting: 'stroke-line',
    running: `${STROKES[tone]} animate-beam`,
    done: STROKES[tone],
    failed: 'stroke-bad',
    stopped: 'stroke-faint',
  }[status];
  const dashes = { waiting: undefined, running: '5 3', done: undefined, failed: '1 4', stopped: '1 4' }[status];
  return <path d={path} className={look} strokeDasharray={dashes} />;
}

/**
 * The work on one command as two beams that split and meet again. Every piece is one step of the
 * server and shows its real state: waiting, running, done, failed or stopped. The text next to it says the same.
 */
export function RunRail({ run }: { run: TurnRun }) {
  const status = (step: StepId): RailStatus => {
    const view = run.steps[step];
    return view ? lookOf(view) : 'waiting';
  };
  const deep = run.mode === 'deep';
  const single = run.mode === 'quick' || run.mode === 'single';
  const agent: AgentId = run.agent === 'gemini' ? 'gemini' : 'claude';
  const width = single ? 48 : deep ? 118 : 76;

  return (
    <svg viewBox={`0 0 ${width} 20`} width={width} height="20" fill="none" strokeWidth="2.2" strokeLinecap="round" className="shrink-0" aria-hidden>
      {single ? (
        <Beam path="M2 10H46" tone={agent} status={status(`${agent}.answer`)} />
      ) : (
        <>
          <Beam path="M2 10h7" tone="muted" status={status('brief')} />
          <Beam path="M12 10c6 0 5-7 11-7h20" tone="claude" status={status('claude.analysis')} />
          <Beam path="M12 10c6 0 5 7 11 7h20" tone="gemini" status={status('gemini.analysis')} />
          {deep && (
            <>
              <Beam path="M46 17h6c7 0 6-11 13-14" tone="gemini" status={status('gemini.critique')} />
              <Beam path="M69 3h17" tone="claude" status={status('claude.response')} />
              <Beam path="M89 3c7 0 6 7 13 7h14" tone="final" status={status('claude.final')} />
            </>
          )}
          {!deep && (
            <>
              <Beam path="M46 3c7 0 6 7 13 7h15" tone="final" status={status('claude.final')} />
              <Beam path="M46 17c7 0 6-7 13-7" tone="final" status={status('claude.final')} />
            </>
          )}
        </>
      )}
    </svg>
  );
}
