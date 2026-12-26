'use client';

import { useRoom, useRoomState } from '@/components/room-context';
import { NumberField } from '@/components/ui/fields';
import { UsagePanel } from '@/components/usage/usage-panel';
import { formatUsd } from '@/lib/format';

export function CostSettings() {
  const { store, config } = useRoom();
  const limits = useRoomState((state) => state.settings.limits);
  const { dailyUsd, monthlyUsd, timezone } = config.budget;

  const change = (name: 'dailyUsd' | 'monthlyUsd', value: number | undefined) => {
    const { [name]: _previous, ...others } = limits;
    void store.updateSettings({ limits: value === undefined ? others : { ...others, [name]: value } }).then(() => store.refreshUsage());
  };

  return (
    <div className="space-y-8">
      {config.demo && <p className="text-sm text-muted">Mode DEMO tidak memanggil AI, jadi tidak ada biaya. Batas di bawah berlaku begitu API key dipasang.</p>}
      <UsagePanel />
      <section className="space-y-5">
        <div className="space-y-1">
          <h3 className="font-semibold">Batas saya</h3>
          <p className="text-sm text-muted">
            Server membatasi {formatUsd(dailyUsd)} per hari dan {formatUsd(monthlyUsd)} per bulan. Di sini batasnya hanya bisa diperketat.
          </p>
        </div>
        <NumberField
          label="Batas harian saya (USD)"
          value={limits.dailyUsd}
          min={0}
          max={dailyUsd}
          fallback={`${dailyUsd.toLocaleString('id-ID')} (server)`}
          onChange={(value) => change('dailyUsd', value)}
        />
        <NumberField
          label="Batas bulanan saya (USD)"
          value={limits.monthlyUsd}
          min={0}
          max={monthlyUsd}
          fallback={`${monthlyUsd.toLocaleString('id-ID')} (server)`}
          onChange={(value) => change('monthlyUsd', value)}
        />
      </section>
      <p className="text-sm text-muted">
        Biaya dihitung dari jumlah token yang dilaporkan penyedia dikali harga di tab Model. Tagihan resmi tetap dari Anthropic dan Google. Hari berganti
        pukul 00.00 ({timezone}).
        {!config.usageStore.durable && ' Catatan ini hilang saat server dimulai ulang, karena server belum punya penyimpanan tetap.'}
      </p>
    </div>
  );
}
