import type { ReactNode } from 'react';
import { RoomMark } from '@/components/ui/glyphs';
import { APP_NAME, APP_TAGLINE } from '@/config/app';

/** The page outside the room: signing in, or finishing the setup. */
export function GateFrame({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-md space-y-8">
        <div className="space-y-3">
          <RoomMark size={44} />
          <h1 className="text-2xl font-bold leading-tight tracking-tight">{APP_NAME}</h1>
          <p className="text-body text-muted">{APP_TAGLINE}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
