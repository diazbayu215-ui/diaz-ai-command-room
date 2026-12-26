import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useId } from 'react';
import { formatUsd } from '@/lib/format';

/** How much of a limit is used. The state is written out next to the colour. */
export function BudgetMeter({ label, usedUsd, limitUsd, warningRatio }: { label: string; usedUsd: number; limitUsd: number; warningRatio: number }) {
  const id = useId();
  const ratio = limitUsd > 0 ? usedUsd / limitUsd : 1;
  const percent = Math.min(100, Math.round(ratio * 100));
  const state = ratio >= 1 ? 'exceeded' : ratio >= warningRatio ? 'warning' : 'ok';
  const colour = { ok: 'bg-final', warning: 'bg-warn', exceeded: 'bg-bad' }[state];
  const track = { ok: 'bg-final/15', warning: 'bg-warn/20', exceeded: 'bg-bad/20' }[state];

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <span id={id} className="text-sm font-semibold">
          {label}
        </span>
        <span className="text-sm text-muted">
          <span className="text-lg font-semibold text-text">{formatUsd(usedUsd)}</span> dari {formatUsd(limitUsd)}
        </span>
      </div>
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${formatUsd(usedUsd)} dari ${formatUsd(limitUsd)}`}
        className={`h-2 overflow-hidden rounded-full ${track}`}
      >
        <div className={`h-full rounded-full ${colour}`} style={{ width: `${percent}%` }} />
      </div>
      {state !== 'ok' && (
        <p className={`flex items-center gap-1.5 text-sm font-semibold ${state === 'warning' ? 'text-warn' : 'text-bad'}`}>
          {state === 'warning' ? <TriangleAlert size={15} aria-hidden /> : <CircleAlert size={15} aria-hidden />}
          {state === 'warning' ? 'Mendekati batas' : 'Batas tercapai'}
        </p>
      )}
    </div>
  );
}
