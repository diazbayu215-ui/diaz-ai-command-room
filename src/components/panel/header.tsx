'use client';

import { Menu, Settings } from 'lucide-react';
import { useRoomState } from '@/components/room-context';
import { IconButton } from '@/components/ui/button';
import { RoomMark } from '@/components/ui/glyphs';
import { APP_NAME } from '@/config/app';
import { MODES } from '@/config/members';
import { ConnectionButton } from './connection';

export function Header({ onMenu, onStatus, onSettings }: { onMenu: () => void; onStatus: () => void; onSettings: () => void }) {
  // While the agents work, the mode of their command counts, not the one chosen for the next.
  const mode = useRoomState((state) => state.turns.find((turn) => state.connections[turn.id])?.run.mode ?? state.settings.mode);
  return (
    <header className="flex shrink-0 items-center gap-1 border-b border-line px-1 pt-[env(safe-area-inset-top)] sm:px-3">
      <IconButton label="Daftar percakapan" onClick={onMenu} className="lg:hidden">
        <Menu size={21} aria-hidden />
      </IconButton>
      <div className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 lg:pl-2">
        <RoomMark size={26} className="hidden shrink-0 xs:block" />
        <div className="min-w-0">
          <h1 className="text-[0.8125rem] font-bold leading-tight tracking-tight sm:text-[0.9375rem]">{APP_NAME}</h1>
          <p className="text-xs text-muted">Mode {MODES[mode].label}</p>
        </div>
      </div>
      <ConnectionButton onOpen={onStatus} />
      <IconButton label="Pengaturan" onClick={onSettings}>
        <Settings size={20} aria-hidden />
      </IconButton>
    </header>
  );
}
