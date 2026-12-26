'use client';

import { useModelLabel } from '@/components/room-context';
import { MEMBERS, stepTitle } from '@/config/members';
import { workingMs } from '@/lib/client/turn-view';
import { formatDuration, formatTokens, formatUsd } from '@/lib/format';
import type { TurnRun } from '@/types/chat';

/** Cost and time of one command, step by step. */
export function TurnDetails({ run }: { run: TurnRun }) {
  const labelOf = useModelLabel();
  const results = Object.values(run.steps).flatMap((view) => (view.result ? [view.result] : []));
  if (results.length === 0) return null;
  const estimated = results.some((result) => result.usage.estimated);

  return (
    <details className="px-1 text-sm text-muted">
      <summary className="flex min-h-11 items-center gap-2 tabular-nums">
        <span>{run.demo ? 'DEMO, tanpa biaya' : formatUsd(run.costUsd)}</span>
        <span aria-hidden>·</span>
        <span>{formatDuration(workingMs(run))}</span>
        <span className="underline decoration-edge underline-offset-3">Rincian</span>
      </summary>
      <div className="overflow-x-auto pb-2" tabIndex={0} role="group" aria-label="Rincian langkah, geser untuk melihat semua kolom">
        <table className="w-full min-w-md text-left tabular-nums">
          <thead className="text-faint">
            <tr>
              {['Langkah', 'Model', 'Token masuk', 'Token keluar', 'Biaya', 'Waktu'].map((head) => (
                <th key={head} scope="col" className="border-b border-line py-1.5 pr-4 font-medium">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.map(({ step, owner, model, usage, durationMs }) => (
              <tr key={step}>
                <td className="py-1.5 pr-4">
                  {stepTitle(step, run.mode)}
                  {owner !== 'system' && `, ${MEMBERS[owner].name}`}
                </td>
                <td className="py-1.5 pr-4">{model ? labelOf(model) : 'tanpa AI'}</td>
                <td className="py-1.5 pr-4">{formatTokens(usage.input + usage.cachedInput + usage.cacheWrite)}</td>
                <td className="py-1.5 pr-4">{formatTokens(usage.output)}</td>
                <td className="py-1.5 pr-4">
                  {formatUsd(usage.costUsd)}
                  {!usage.priced && ' (harga belum lengkap)'}
                </td>
                <td className="py-1.5">{formatDuration(durationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {estimated && <p className="pt-2">Sebagian biaya adalah perkiraan, karena sambungan ke penyedia terputus sebelum hitungan akhirnya datang.</p>}
      </div>
    </details>
  );
}
