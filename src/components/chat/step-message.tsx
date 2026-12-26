'use client';

import { memo, useState } from 'react';
import { useModelLabel } from '@/components/room-context';
import { CopyButton } from '@/components/ui/copy-button';
import { AgentAvatar } from '@/components/ui/glyphs';
import { MEMBERS, stepTitle } from '@/config/members';
import { activityOf, lookOf } from '@/lib/client/turn-view';
import { formatWhen } from '@/lib/format';
import type { AgentId, RunMode } from '@/types/agents';
import type { StepView } from '@/types/chat';
import { Elapsed } from './elapsed';
import { Foldable, FOLD_CHARS } from './foldable';
import { Markdown } from './markdown';
import { SearchSuggestions, Sources } from './sources';

const LOOKS: Record<AgentId, { beam: string; body: string }> = {
  // Claude speaks from the left, Gemini from the right, so they can be told apart without reading or colour.
  claude: { beam: 'left-0 text-claude', body: 'pl-4 pr-3 rounded-r-2xl' },
  gemini: { beam: 'right-0 text-gemini', body: 'pl-3.5 pr-4 rounded-l-2xl' },
};

export function DemoTag() {
  return <span className="rounded border border-warn px-1 text-xs font-semibold text-warn">DEMO</span>;
}

function StatusLine({ view }: { view: StepView }) {
  const { label, detail } = activityOf(view);
  const look = lookOf(view);
  if (look === 'done') return null;
  const explanation = look === 'failed' ? view.error?.message : detail;
  return (
    <p className={`text-sm ${look === 'failed' ? 'text-bad' : 'text-muted'}`}>
      <span className="font-semibold">{label}</span>
      {look === 'running' && (
        <>
          {' '}
          <Elapsed since={view.startedAt} />
        </>
      )}
      {explanation && <span className="block wrap-anywhere">{explanation}</span>}
    </p>
  );
}

/** One message of Claude or Gemini: an answer, an analysis, a critique or a response. */
export const StepMessage = memo(function StepMessage({ view, mode, demo, foldable }: { view: StepView; mode: RunMode; demo: boolean; foldable: boolean }) {
  const labelOf = useModelLabel();
  const [opened, setOpened] = useState<boolean | null>(null);
  const agent = view.owner === 'gemini' ? 'gemini' : 'claude';
  const { name, role } = MEMBERS[agent];
  const look = LOOKS[agent];
  const { result } = view;
  const text = result?.text ?? view.text;
  const title = stepTitle(view.step, mode);
  const canFold = text.length > FOLD_CHARS && (foldable || opened !== null);
  const folded = canFold && !(opened ?? !foldable);

  return (
    <section role="group" aria-label={`${name}, ${role}: ${title}`} className="relative min-w-0">
      <span className={`beam absolute inset-y-0 w-[3px] rounded-full ${look.beam}`} data-status={lookOf(view)} aria-hidden />
      <div className={`flex h-full flex-col gap-2.5 bg-surface py-3 ${look.body}`}>
        <header className="flex items-start gap-2.5">
          <AgentAvatar agent={agent} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 leading-tight">
              <span className="font-semibold">{name}</span>
              <span className="text-sm text-muted">{role}</span>
              {demo && <DemoTag />}
            </p>
            <p className="mt-0.5 text-xs text-faint">
              {title} · {demo ? 'contoh' : labelOf(view.model)} · <time dateTime={view.startedAt}>{formatWhen(view.startedAt)}</time>
            </p>
          </div>
          {result && <CopyButton text={result.text} label={`Salin ${title.toLowerCase()} ${name}`} className="-mr-1 -mt-1.5" />}
        </header>
        <StatusLine view={view} />
        {text && (
          <Foldable folded={folded} onToggle={canFold ? () => setOpened(folded) : null}>
            <div className="text-body">
              <Markdown text={text} growing={view.status === 'running'} />
            </div>
          </Foldable>
        )}
        {result?.finish === 'truncated' && (
          <p className="text-sm text-warn">Teks ini terpotong oleh batas token. Naikkan batasnya di Pengaturan, tab Model.</p>
        )}
        {result?.notices.map((notice) => (
          <p key={notice} className="text-sm text-muted">
            {notice}
          </p>
        ))}
        {result && <Sources sources={result.sources} />}
        {result?.searchSuggestions && <SearchSuggestions html={result.searchSuggestions} />}
      </div>
    </section>
  );
});
