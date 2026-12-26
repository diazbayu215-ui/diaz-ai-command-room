'use client';

import { useRoom, useRoomState } from '@/components/room-context';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/fields';
import { Sheet } from '@/components/ui/sheet';
import { MODE_ORDER, MODES } from '@/config/members';
import { formatUsd } from '@/lib/format';
import type { AgentChoice } from '@/types/agents';

const AGENTS: readonly { value: AgentChoice; label: string }[] = [
  { value: 'auto', label: 'Otomatis' },
  { value: 'claude', label: 'Claude' },
  { value: 'gemini', label: 'Gemini' },
];

export function ModeSheet({ onClose }: { onClose: () => void }) {
  const { store, config } = useRoom();
  const { mode, agent } = useRoomState((state) => state.settings);
  const averages = useRoomState((state) => state.report?.averages);
  const oneAgent = mode === 'quick' || mode === 'single';

  return (
    <Sheet
      title="Mode kerja"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          Pakai {MODES[mode].label}
        </Button>
      }
    >
      <fieldset className="space-y-2">
        <legend className="sr-only">Pilih mode</legend>
        {MODE_ORDER.map((id) => {
          const average = averages?.[id];
          return (
            <label
              key={id}
              className="flex cursor-pointer gap-3 rounded-2xl border border-line px-4 py-3 has-checked:border-final has-checked:bg-raised has-focus-visible:outline-2 has-focus-visible:outline-text"
            >
              <input
                type="radio"
                name="mode"
                className="mt-1 size-4 shrink-0 accent-final"
                checked={mode === id}
                onChange={() => void store.updateSettings({ mode: id })}
              />
              <span className="space-y-0.5">
                <span className="block font-semibold">{MODES[id].label}</span>
                <span className="block text-sm text-muted">{MODES[id].summary}</span>
                {average && !config.demo && (
                  <span className="block text-sm text-muted">
                    Rata-rata Anda {formatUsd(average.costUsd)} per perintah
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      {oneAgent && (
        <div className="pt-5">
          <Segmented
            label="Siapa yang menjawab"
            value={mode === 'single' && agent === 'auto' ? 'claude' : agent}
            options={mode === 'single' ? AGENTS.slice(1) : AGENTS}
            onChange={(value) => void store.updateSettings({ agent: value })}
            hint={mode === 'quick' ? 'Otomatis memilih Gemini untuk informasi terkini, dan Claude untuk pekerjaan lain.' : undefined}
          />
        </div>
      )}
      <p className="pt-5 text-sm text-muted">
        Untuk satu perintah saja, tulis @claude, @gemini, @team, atau @deep di dalam perintahnya.
      </p>
    </Sheet>
  );
}
