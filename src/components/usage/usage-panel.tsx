'use client';

import { useEffect } from 'react';
import { useModelLabel, useRoom, useRoomState } from '@/components/room-context';
import { MEMBERS, MODE_ORDER, MODES, stepTitle } from '@/config/members';
import { formatTokens, formatUsd, formatWhen } from '@/lib/format';
import type { AgentId } from '@/types/agents';
import type { UsageReport } from '@/types/api';
import { BudgetMeter } from './budget-meter';
import { DailyCostChart } from './daily-cost-chart';

const KEYS: Record<AgentId, string> = { claude: 'bg-chart-claude', gemini: 'bg-chart-gemini' };

function AgentTotal({ agent, total }: { agent: AgentId; total: UsageReport['byAgent'][AgentId] }) {
  const { name } = MEMBERS[agent];
  return (
    <div role="group" aria-label={`${name} bulan ini`} className="flex-1 space-y-1 rounded-2xl border border-line px-4 py-3">
      <p className="flex items-center gap-2 text-sm text-muted">
        <span className={`size-2.5 rounded-xs ${KEYS[agent]}`} aria-hidden />
        {name} bulan ini
      </p>
      <p className="text-xl font-semibold">{formatUsd(total.costUsd)}</p>
      <p className="text-sm text-muted">
        {total.calls.toLocaleString('id-ID')} panggilan, {formatTokens(total.input)} token masuk, {formatTokens(total.output)} keluar
        {total.searches > 0 && `, ${total.searches.toLocaleString('id-ID')} pencarian`}
      </p>
    </div>
  );
}

function Averages({ averages }: { averages: UsageReport['averages'] }) {
  const known = MODE_ORDER.filter((mode) => averages[mode]);
  if (known.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Biaya rata-rata per perintah</h3>
      <ul className="space-y-1 text-sm">
        {known.map((mode) => (
          <li key={mode} className="flex justify-between gap-3">
            <span>{MODES[mode].label}</span>
            <span className="text-muted">
              <span className="text-text">{formatUsd(averages[mode]!.costUsd)}</span> dari {averages[mode]!.runs} perintah
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecentCalls({ entries }: { entries: UsageReport['recent'] }) {
  const labelOf = useModelLabel();
  if (entries.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Panggilan terakhir</h3>
      <table aria-label="Panggilan terakhir" className="w-full text-left text-sm">
        <thead className="sr-only">
          <tr>
            <th scope="col">Pekerjaan</th>
            <th scope="col">Biaya</th>
          </tr>
        </thead>
        <tbody>
          {entries.slice(0, 20).map((entry) => (
            <tr key={entry.id} className="border-t border-line align-top first:border-t-0">
              <td className="py-2 pr-3">
                {stepTitle(entry.step, entry.mode)}
                <span className="block text-xs text-faint">
                  {labelOf(entry.model)} · {formatWhen(entry.at)}
                </span>
              </td>
              <td className="py-2 text-right tabular-nums">
                {formatUsd(entry.costUsd)}
                {entry.estimated && <span className="block text-xs text-faint">perkiraan</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** What the agents cost so far, from the server's own records. */
export function UsagePanel() {
  const { store, config } = useRoom();
  const report = useRoomState((state) => state.report);
  const problem = useRoomState((state) => state.reportError);

  useEffect(() => {
    void store.refreshUsage();
  }, [store]);

  if (!report) return <p className="text-sm text-muted">{problem ? problem.message : 'Memuat catatan biaya.'}</p>;
  const { snapshot, byAgent, byDay, recent, averages } = report;
  return (
    <div className="space-y-7">
      {problem && <p className="text-sm text-bad">Angka di bawah belum diperbarui. {problem.message}</p>}
      <div className="space-y-5">
        <BudgetMeter label="Hari ini" usedUsd={snapshot.dayUsd} limitUsd={snapshot.dayLimitUsd} warningRatio={config.budget.warningRatio} />
        <BudgetMeter label="Bulan ini" usedUsd={snapshot.monthUsd} limitUsd={snapshot.monthLimitUsd} warningRatio={config.budget.warningRatio} />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <AgentTotal agent="claude" total={byAgent.claude} />
        <AgentTotal agent="gemini" total={byAgent.gemini} />
      </div>
      <DailyCostChart days={byDay} />
      <Averages averages={averages} />
      <RecentCalls entries={recent} />
    </div>
  );
}
