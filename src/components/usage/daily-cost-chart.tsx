'use client';

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { MEMBERS } from '@/config/members';
import { formatDay, formatUsd } from '@/lib/format';
import type { AgentId } from '@/types/agents';
import type { UsageReport } from '@/types/api';
import { costTicks } from './cost-scale';

type Day = UsageReport['byDay'][number];

const SERIES: readonly { agent: AgentId; field: 'claudeUsd' | 'geminiUsd'; fill: string }[] = [
  { agent: 'claude', field: 'claudeUsd', fill: 'bg-chart-claude' },
  { agent: 'gemini', field: 'geminiUsd', fill: 'bg-chart-gemini' },
];

const totalOf = (day: Day) => day.claudeUsd + day.geminiUsd;
const TITLE = 'Biaya per hari, 14 hari terakhir';

function Columns({ days }: { days: readonly Day[] }) {
  const today = days.length - 1;
  const [active, setActive] = useState(today);
  const columns = useRef<HTMLDivElement>(null);
  const ticks = costTicks(Math.max(...days.map(totalOf)));
  const top = ticks.at(-1)!;
  const shown = days[active] ?? days[today]!;

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -days.length, End: days.length }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = Math.min(today, Math.max(0, active + step));
    setActive(next);
    columns.current?.querySelectorAll('button')[next]?.focus();
  };

  // A finger belongs to the column it first touched; letting go of it lets a swipe pass over the others.
  const onPointerDown = (event: PointerEvent) => {
    const column = event.target as Element;
    if (column.hasPointerCapture?.(event.pointerId)) column.releasePointerCapture(event.pointerId);
  };

  return (
    <div role="group" aria-label={TITLE} className="space-y-3">
      {/* Works like a tooltip, but never covers the chart and also answers to a tap. */}
      <p role="status" className="min-h-10 text-sm text-muted">
        <span className="text-base font-semibold text-text">{formatUsd(totalOf(shown))}</span> pada {formatDay(shown.day)}
        <span className="flex gap-4">
          {SERIES.map(({ agent, field, fill }) => (
            <span key={agent} className="flex items-center gap-1.5">
              <span className={`h-[3px] w-3 rounded-full ${fill}`} aria-hidden />
              {MEMBERS[agent].name} <span className="text-text">{formatUsd(shown[field])}</span>
            </span>
          ))}
        </span>
      </p>
      <div className="flex gap-2">
        <div className="relative h-36 flex-1">
          {ticks.map((tick) => (
            <span key={tick} className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden />
          ))}
          <div
            ref={columns}
            className="absolute inset-0 flex touch-pan-y"
            onPointerDown={onPointerDown}
            onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(today)}
            onKeyDown={onKeyDown}
          >
            {days.map((day, index) => {
              const segments = SERIES.filter(({ field }) => day[field] > 0);
              return (
                <button
                  key={day.day}
                  type="button"
                  tabIndex={index === active ? 0 : -1}
                  aria-label={`${formatDay(day.day)}: Claude ${formatUsd(day.claudeUsd)}, Gemini ${formatUsd(day.geminiUsd)}`}
                  onPointerEnter={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onClick={() => setActive(index)}
                  className={`flex h-full min-w-0 flex-1 flex-col-reverse items-center gap-0.5 rounded-sm px-[3px] ${index === active ? 'bg-text/6' : ''}`}
                >
                  {segments.map(({ agent, field, fill }, place) => (
                    <span
                      key={agent}
                      className={`w-full max-w-6 ${fill} ${place === segments.length - 1 ? 'rounded-t' : ''}`}
                      style={{ height: `${(day[field] / top) * 100}%`, minHeight: 2 }}
                    />
                  ))}
                </button>
              );
            })}
          </div>
        </div>
        <div className="relative h-36 w-14 text-xs text-faint tabular-nums" aria-hidden>
          {ticks.map((tick) => (
            <span key={tick} className="absolute translate-y-1/2" style={{ bottom: `${(tick / top) * 100}%` }}>
              {formatUsd(tick)}
            </span>
          ))}
        </div>
      </div>
      <div className="flex justify-between pr-16 text-xs text-faint" aria-hidden>
        <span>{formatDay(days[0]!.day)}</span>
        <span>{formatDay(days[Math.floor(today / 2)]!.day)}</span>
        <span>{formatDay(days[today]!.day)}</span>
      </div>
    </div>
  );
}

function Table({ days }: { days: readonly Day[] }) {
  return (
    <table aria-label={TITLE} className="w-full text-left text-sm tabular-nums">
      <thead className="text-faint">
        <tr>
          {['Hari', 'Claude', 'Gemini', 'Jumlah'].map((head) => (
            <th key={head} scope="col" className="border-b border-line py-1.5 pr-3 font-medium">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...days].reverse().map((day) => (
          <tr key={day.day}>
            <td className="py-1 pr-3">{formatDay(day.day)}</td>
            <td className="py-1 pr-3">{formatUsd(day.claudeUsd)}</td>
            <td className="py-1 pr-3">{formatUsd(day.geminiUsd)}</td>
            <td className="py-1">{formatUsd(totalOf(day))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DailyCostChart({ days }: { days: readonly Day[] }) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const empty = days.every((day) => totalOf(day) === 0);
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <div className="flex items-center justify-between gap-3">
        <h3 id={id} className="text-sm font-semibold">
          {TITLE}
        </h3>
        {!empty && (
          <button
            type="button"
            onClick={() => setAsTable(!asTable)}
            className="min-h-11 shrink-0 rounded-lg text-sm text-muted underline decoration-edge underline-offset-3 hover:text-text"
          >
            {asTable ? 'Lihat grafik' : 'Lihat tabel'}
          </button>
        )}
      </div>
      {empty ? <p className="text-sm text-muted">Belum ada biaya dalam 14 hari terakhir.</p> : asTable ? <Table days={days} /> : <Columns days={days} />}
    </section>
  );
}
