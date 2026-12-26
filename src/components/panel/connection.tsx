'use client';

import { RefreshCw } from 'lucide-react';
import { useRoom, useRoomState } from '@/components/room-context';
import { Button } from '@/components/ui/button';
import { AgentAvatar } from '@/components/ui/glyphs';
import { Sheet } from '@/components/ui/sheet';
import { MEMBERS } from '@/config/members';
import { formatWhen } from '@/lib/format';
import type { AgentId } from '@/types/agents';
import type { ProviderState } from '@/types/api';

const AGENTS: readonly AgentId[] = ['claude', 'gemini'];

const WORDS: Record<ProviderState, string> = {
  connected: 'terhubung',
  demo: 'mode DEMO',
  not_configured: 'belum diatur',
  error: 'bermasalah',
  checking: 'diperiksa',
};

function useConnection(agent: AgentId): ProviderState {
  const status = useRoomState((state) => state.providers[agent]);
  const checking = useRoomState((state) => state.checkingStatus);
  return checking || !status ? 'checking' : status.state;
}

/** Each state has its own shape, so it can be read without telling colours apart. */
function StateMark({ state }: { state: ProviderState }) {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden className="shrink-0">
      {state === 'connected' && <circle cx="6" cy="6" r="4" className="fill-ok" />}
      {state === 'error' && <path d="M6 .8 11.2 6 6 11.2.8 6Z" className="fill-bad" />}
      {state === 'demo' && (
        <>
          <circle cx="6" cy="6" r="3.75" className="fill-none stroke-warn" strokeWidth="1.5" />
          <path d="M6 2.2a3.8 3.8 0 0 1 0 7.6Z" className="fill-warn" />
        </>
      )}
      {state === 'not_configured' && <circle cx="6" cy="6" r="3.75" className="fill-none stroke-faint" strokeWidth="1.5" />}
      {state === 'checking' && <circle cx="6" cy="6" r="3.75" className="fill-none stroke-faint" strokeWidth="1.5" strokeDasharray="2.4 2.3" />}
    </svg>
  );
}

function Member({ agent, state }: { agent: AgentId; state: ProviderState }) {
  return (
    <span className="flex items-center gap-2">
      <span className="relative">
        <AgentAvatar agent={agent} size={28} />
        <span className="absolute -bottom-1 -right-1 rounded-full bg-bg p-px">
          <StateMark state={state} />
        </span>
      </span>
      <span className="hidden text-left text-xs leading-tight md:block">
        <span className="block font-semibold">{MEMBERS[agent].name}</span>
        <span className="block text-muted">{WORDS[state]}</span>
      </span>
    </span>
  );
}

/** Both connections in the header. The words are in its name, and on larger screens next to it. */
export function ConnectionButton({ onOpen }: { onOpen: () => void }) {
  const claude = useConnection('claude');
  const gemini = useConnection('gemini');
  return (
    <button
      type="button"
      aria-label={`Status koneksi. Claude ${WORDS[claude]}, Gemini ${WORDS[gemini]}`}
      onClick={onOpen}
      className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-2 hover:bg-raised md:gap-4"
    >
      <Member agent="claude" state={claude} />
      <Member agent="gemini" state={gemini} />
    </button>
  );
}

function ConnectionDetails({ agent }: { agent: AgentId }) {
  const status = useRoomState((state) => state.providers[agent]);
  const state = useConnection(agent);
  return (
    <li className="flex gap-3.5 py-4">
      <AgentAvatar agent={agent} size={36} />
      <div className="min-w-0 space-y-0.5">
        <p className="flex items-center gap-2 font-semibold">
          {MEMBERS[agent].name} {WORDS[state]} <StateMark state={state} />
        </p>
        {status && (
          <p className="text-sm text-muted">
            {status.modelLabel ?? status.model}, diperiksa {formatWhen(status.checkedAt)}
          </p>
        )}
        {status?.error && <p className="text-sm text-bad wrap-anywhere">{status.error.message}</p>}
      </div>
    </li>
  );
}

export function ConnectionSheet({ onClose }: { onClose: () => void }) {
  const { store, config } = useRoom();
  const checking = useRoomState((state) => state.checkingStatus);
  return (
    <Sheet
      title="Status koneksi"
      onClose={onClose}
      footer={
        <Button disabled={checking} onClick={() => void store.refreshStatus(true)}>
          <RefreshCw size={16} aria-hidden />
          Periksa ulang
        </Button>
      }
    >
      <ul className="divide-y divide-line">
        {AGENTS.map((agent) => (
          <ConnectionDetails key={agent} agent={agent} />
        ))}
      </ul>
      <p className="pt-2 text-sm text-muted">
        {config.demo
          ? 'Mode DEMO tidak menghubungi Claude maupun Gemini. Isi API key di server untuk memakai AI sungguhan.'
          : 'Pemeriksaan ini hanya menanyakan apakah model tersedia untuk API key di server, jadi tidak memakan biaya.'}
      </p>
    </Sheet>
  );
}
