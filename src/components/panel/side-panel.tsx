'use client';

import { Bot, Ellipsis, SlidersHorizontal, SquarePen, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { useRoom, useRoomState } from '@/components/room-context';
import type { SettingsTab } from '@/components/settings/settings-sheet';
import { Button, IconButton } from '@/components/ui/button';
import { formatUsd, formatWhen } from '@/lib/format';

function SettingsLink({ icon, label, detail, onClick }: { icon: ReactNode; label: string; detail?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-muted hover:bg-raised hover:text-text">
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {detail && <span className="text-xs tabular-nums text-faint">{detail}</span>}
    </button>
  );
}

/** Conversations and the way to the settings: a column on large screens, a drawer on phones. */
export function SidePanel({ onOpened, onThreadMenu, onSettings }: {
  /** A conversation was chosen; on phones the drawer closes. */
  onOpened: () => void;
  onThreadMenu: (id: string) => void;
  onSettings: (tab: SettingsTab) => void;
}) {
  const { store, config } = useRoom();
  const threads = useRoomState((state) => state.threads);
  const openId = useRoomState((state) => state.threadId);
  const usage = useRoomState((state) => state.usage);

  const open = (id: string | null) => {
    void store.openThread(id);
    onOpened();
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <Button onClick={() => open(null)} className="shrink-0">
        <SquarePen size={17} aria-hidden />
        Percakapan baru
      </Button>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        {threads.length === 0 && <p className="px-3 py-2 text-sm text-muted">Belum ada percakapan. Perintah pertama Anda memulainya.</p>}
        <ul className="space-y-0.5">
          {threads.map((thread) => (
            <li key={thread.id} className="flex items-center rounded-xl hover:bg-raised has-aria-[current]:bg-raised">
              <button
                type="button"
                aria-current={thread.id === openId ? 'true' : undefined}
                onClick={() => open(thread.id)}
                className="min-w-0 flex-1 rounded-xl py-2 pl-3 text-left"
              >
                <span className="block truncate text-sm">{thread.title}</span>
                <span className="block text-xs text-faint">{formatWhen(thread.updatedAt)}</span>
              </button>
              <IconButton label={`Menu ${thread.title}`} onClick={() => onThreadMenu(thread.id)}>
                <Ellipsis size={18} aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      </div>
      <nav aria-label="Pengaturan" className="shrink-0 border-t border-line pt-2">
        <SettingsLink icon={<Bot size={18} aria-hidden />} label="Agent" onClick={() => onSettings('agent')} />
        <SettingsLink icon={<SlidersHorizontal size={18} aria-hidden />} label="Model" onClick={() => onSettings('model')} />
        <SettingsLink
          icon={<Wallet size={18} aria-hidden />}
          label="Biaya"
          detail={config.demo ? 'DEMO' : usage ? `Hari ini ${formatUsd(usage.dayUsd)}` : undefined}
          onClick={() => onSettings('cost')}
        />
      </nav>
    </div>
  );
}
