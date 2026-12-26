'use client';

import { useRoom, useRoomState } from '@/components/room-context';
import { NumberField, Select } from '@/components/ui/fields';
import { MEMBERS } from '@/config/members';
import { modelsInUse } from '@/lib/client/settings';
import { formatFullDay, formatUsd } from '@/lib/format';
import type { AgentId, ModelSlot } from '@/types/agents';
import type { PublicConfig } from '@/types/api';

const SLOTS: Record<AgentId, readonly { slot: ModelSlot; label: string }[]> = {
  claude: [
    { slot: 'claudeMain', label: 'Claude, model utama' },
    { slot: 'claudeFast', label: 'Claude, model hemat' },
  ],
  gemini: [
    { slot: 'geminiMain', label: 'Gemini, model utama' },
    { slot: 'geminiFast', label: 'Gemini, model hemat' },
  ],
};

const MIN_OUTPUT = 1_024;

function Price({ model }: { model: PublicConfig['models'][number] }) {
  const { price } = model;
  if (!price) return <>Harganya belum diatur di server, jadi model ini ditolak sampai MODEL_PRICES_JSON diisi.</>;
  return (
    <>
      {formatUsd(price.input)} masuk dan {formatUsd(price.output)} keluar per 1 juta token
      {price.longPrompt && `, lebih mahal di atas ${price.longPrompt.aboveTokens.toLocaleString('id-ID')} token masuk`}.{' '}
      {/^https:\/\//.test(price.source) ? (
        <a href={price.source} target="_blank" rel="noopener noreferrer" className="underline decoration-edge underline-offset-3">
          Sumber
        </a>
      ) : (
        price.source
      )}
      , {formatFullDay(price.checkedAt)}.
    </>
  );
}

function ModelSelect({ agent, slot, label }: { agent: AgentId; slot: ModelSlot; label: string }) {
  const { store, config } = useRoom();
  const settings = useRoomState((state) => state.settings);
  const chosen = modelsInUse(settings, config)[slot];
  const standard = config.defaults.models[slot];
  const model = config.models.find((item) => item.id === chosen);

  const choose = (id: string) => {
    const { [slot]: _previous, ...others } = settings.models;
    // Nothing is stored for the default, so a later change on the server is followed.
    void store.updateSettings({ models: id === standard ? others : { ...others, [slot]: id } });
  };

  return (
    <Select
      label={label}
      value={chosen}
      options={config.models
        .filter((item) => item.provider === agent)
        .map((item) => ({ value: item.id, label: `${item.label}${item.id === standard ? ' (bawaan)' : ''}` }))}
      onChange={choose}
      hint={
        model && (
          <>
            {model.description} {model.paidOnly && 'Butuh akun API berbayar. '}
            <Price model={model} />
          </>
        )
      }
    />
  );
}

function OutputLimit({ agent }: { agent: AgentId }) {
  const { store, config } = useRoom();
  const settings = useRoomState((state) => state.settings);
  const mainModel = modelsInUse(settings, config)[agent === 'claude' ? 'claudeMain' : 'geminiMain'];
  const model = config.models.find((item) => item.id === mainModel);
  const value = settings.maxOutputTokens[agent];
  const recommended = model?.recommendedMinOutputTokens;
  const low = recommended !== undefined && value !== undefined && value < recommended;
  return (
    <NumberField
      whole
      label={`Maksimal token keluar ${MEMBERS[agent].name}`}
      value={value}
      min={MIN_OUTPUT}
      max={model?.maxOutputTokens ?? 65_536}
      fallback={`${config.defaults.maxOutputTokens[agent].toLocaleString('id-ID')} (bawaan)`}
      onChange={(limit) => {
        const { [agent]: _previous, ...others } = settings.maxOutputTokens;
        void store.updateSettings({ maxOutputTokens: limit === undefined ? others : { ...others, [agent]: limit } });
      }}
      hint={
        low
          ? `Google menyarankan minimal ${recommended.toLocaleString('id-ID')} untuk ${model!.label}. Di bawah itu jawabannya bisa terpotong.`
          : 'Termasuk token untuk berpikir. Lebih kecil berarti lebih murah, tetapi jawaban bisa terpotong.'
      }
    />
  );
}

export function ModelSettings() {
  return (
    <div className="space-y-8">
      <p className="text-sm text-muted">Model utama mengerjakan TEAM, DEEP REVIEW, dan SINGLE. Model hemat dipakai untuk QUICK, pemahaman tugas, dan ringkasan.</p>
      {(['claude', 'gemini'] as const).map((agent) => (
        <section key={agent} className="space-y-5">
          {SLOTS[agent].map(({ slot, label }) => (
            <ModelSelect key={slot} agent={agent} slot={slot} label={label} />
          ))}
          <OutputLimit agent={agent} />
        </section>
      ))}
    </div>
  );
}
