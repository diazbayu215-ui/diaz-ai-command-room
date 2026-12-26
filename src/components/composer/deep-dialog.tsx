'use client';

import { useModelLabel, useRoom } from '@/components/room-context';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { stepTitle } from '@/config/members';
import { formatUsd } from '@/lib/format';
import type { DeepConfirmation } from '@/types/api';

function Amount({ label, usd, children }: { label: string; usd: number; children: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd>
        <span className="text-2xl font-semibold tracking-tight">{formatUsd(usd)}</span>
        <span className="block text-sm text-muted">{children}</span>
      </dd>
    </div>
  );
}

/** Nothing has been sent to the agents yet; the server only worked out the price. */
export function DeepDialog({ confirmation }: { confirmation: DeepConfirmation }) {
  const { store } = useRoom();
  const labelOf = useModelLabel();
  const { estimate, average, snapshot, demo } = confirmation;
  const left = Math.max(0, Math.min(snapshot.dayLimitUsd - snapshot.dayUsd, snapshot.monthLimitUsd - snapshot.monthUsd));

  return (
    <Sheet
      title="Jalankan DEEP REVIEW?"
      onClose={() => store.declineDeep()}
      footer={
        <>
          <Button onClick={(event) => event.currentTarget.closest('dialog')?.close()}>Batal</Button>
          <Button variant="primary" onClick={() => void store.confirmDeep()}>
            Jalankan
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <p className="text-body">Kedua AI menganalisis, Gemini mengkritik proposal Claude, Claude menanggapi, lalu menyusun jawaban akhir.</p>
        {demo ? (
          <p className="text-sm text-muted">Mode DEMO tidak memanggil AI, jadi tidak ada biaya.</p>
        ) : (
          <>
            <dl className="space-y-4">
              <Amount label="Paling mahal" usd={estimate.maxUsd}>
                Dihitung seolah setiap langkah menghabiskan seluruh batas tokennya.
              </Amount>
              {average && (
                <Amount label="Rata-rata Anda" usd={average.costUsd}>
                  {`Dari ${average.runs} DEEP REVIEW yang sudah selesai.`}
                </Amount>
              )}
              <Amount label="Sisa anggaran" usd={left}>
                Yang terkecil antara sisa batas harian dan bulanan.
              </Amount>
            </dl>
            {estimate.unpricedModels.length > 0 && (
              <p className="text-sm text-warn">Belum termasuk {estimate.unpricedModels.map(labelOf).join(', ')}, karena harganya belum diatur di server.</p>
            )}
            <details className="text-sm">
              <summary className="flex min-h-11 items-center text-muted underline decoration-edge underline-offset-3">Rincian per langkah</summary>
              <ul className="space-y-1.5">
                {estimate.steps.map(({ step, model, maxUsd }) => (
                  <li key={step} className="flex justify-between gap-3">
                    <span>
                      {stepTitle(step, 'deep')} <span className="text-faint">{labelOf(model)}</span>
                    </span>
                    <span className="tabular-nums">{formatUsd(maxUsd)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </div>
    </Sheet>
  );
}
