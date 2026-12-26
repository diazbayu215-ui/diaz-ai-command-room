'use client';

import { useRoom, useRoomState } from '@/components/room-context';
import { Segmented, TextArea } from '@/components/ui/fields';
import { AgentAvatar } from '@/components/ui/glyphs';
import { LIMITS } from '@/config/app';
import { MEMBERS } from '@/config/members';
import { formatUsd } from '@/lib/format';
import type { AgentId, EffortSetting, SearchSetting } from '@/types/agents';

const EFFORTS: readonly { value: EffortSetting; label: string }[] = [
  { value: 'auto', label: 'Otomatis' },
  { value: 'low', label: 'Rendah' },
  { value: 'medium', label: 'Sedang' },
  { value: 'high', label: 'Tinggi' },
];

const SEARCHES: readonly { value: SearchSetting; label: string }[] = [
  { value: 'auto', label: 'Otomatis' },
  { value: 'on', label: 'Selalu' },
  { value: 'off', label: 'Mati' },
];

const PLACEHOLDERS: Record<AgentId, string> = {
  claude: 'Contoh: utamakan solusi yang bisa dijalankan tanpa investasi mesin baru.',
  gemini: 'Contoh: selalu hitung ulang angka dan sebutkan standar yang dipakai.',
};

export function AgentSettings() {
  const { store, config } = useRoom();
  const { instructions, preferences, effort, search } = useRoomState((state) => state.settings);
  return (
    <div className="space-y-8">
      {(['claude', 'gemini'] as const).map((agent) => (
        <section key={agent} className="space-y-3">
          <div className="flex items-center gap-3">
            <AgentAvatar agent={agent} size={36} />
            <div>
              <h3 className="font-semibold leading-tight">
                {MEMBERS[agent].name} <span className="font-normal text-muted">{MEMBERS[agent].role}</span>
              </h3>
              <p className="text-sm text-muted">{MEMBERS[agent].does}</p>
            </div>
          </div>
          <TextArea
            label={`Instruksi untuk ${MEMBERS[agent].name}`}
            value={instructions[agent]}
            maxLength={LIMITS.instructionChars}
            placeholder={PLACEHOLDERS[agent]}
            onChange={(text) => void store.updateSettings({ instructions: { ...instructions, [agent]: text } })}
          />
        </section>
      ))}
      <TextArea
        label="Tentang Anda"
        hint="Dibaca kedua agent di setiap percakapan."
        value={preferences}
        maxLength={LIMITS.preferenceChars}
        placeholder="Contoh: saya memimpin produksi di pabrik komponen motor. Pakai satuan metrik."
        onChange={(text) => void store.updateSettings({ preferences: text })}
      />
      <Segmented
        label="Kedalaman berpikir"
        value={effort}
        options={EFFORTS}
        onChange={(value) => void store.updateSettings({ effort: value })}
        hint="Otomatis menyesuaikan dengan mode. Lebih tinggi berarti lebih teliti, lebih lama, dan lebih mahal."
      />
      <Segmented
        label="Pencarian web oleh Gemini"
        value={search}
        options={SEARCHES}
        onChange={(value) => void store.updateSettings({ search: value })}
        hint={
          config.searchPrice
            ? `Otomatis mencari hanya saat tugasnya butuh informasi terkini. Setiap pencarian dihitung ${formatUsd(config.searchPrice.usdPerThousand / 1_000)}.`
            : 'Otomatis mencari hanya saat tugasnya butuh informasi terkini. Harga pencarian belum diatur di server.'
        }
      />
    </div>
  );
}
