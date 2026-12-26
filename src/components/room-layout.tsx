'use client';

import { useRef, useState } from 'react';
import { ChatView } from './chat/chat-view';
import { BudgetNotice } from './composer/budget-notice';
import { Composer, type ComposerHandle } from './composer/composer';
import { DeepDialog } from './composer/deep-dialog';
import { SignInForm } from './gate/sign-in-form';
import { ConnectionSheet } from './panel/connection';
import { Header } from './panel/header';
import { SidePanel } from './panel/side-panel';
import { ThreadSheet } from './panel/thread-sheet';
import { useRoom, useRoomState } from './room-context';
import { SettingsSheet, type SettingsTab } from './settings/settings-sheet';
import { Sheet } from './ui/sheet';

type Panel = { show: 'threads' } | { show: 'status' } | { show: 'settings'; tab: SettingsTab } | { show: 'thread'; id: string };

function Strip({ children }: { children: string }) {
  return <p className="shrink-0 border-b border-line bg-surface px-4 py-2 text-center text-sm text-warn">{children}</p>;
}

/** Everything on the screen: header, conversations, chat and composer, and at most one open sheet. */
export function RoomLayout({ onSignedOut }: { onSignedOut: () => void }) {
  const { store, config } = useRoom();
  const ready = useRoomState((state) => state.ready);
  const storage = useRoomState((state) => state.storage);
  const signedOut = useRoomState((state) => state.signedOut);
  const confirmation = useRoomState((state) => state.confirmation);
  const [panel, setPanel] = useState<Panel | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const close = () => setPanel(null);

  const sidePanel = (
    <SidePanel
      onOpened={close}
      onThreadMenu={(id) => setPanel({ show: 'thread', id })}
      onSettings={(tab) => setPanel({ show: 'settings', tab })}
    />
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Header
        onMenu={() => setPanel({ show: 'threads' })}
        onStatus={() => setPanel({ show: 'status' })}
        onSettings={() => setPanel({ show: 'settings', tab: 'agent' })}
      />
      {config.demo && <Strip>DEMO. Jawaban di sini contoh, bukan dari Claude atau Gemini.</Strip>}
      {storage === 'unavailable' && <Strip>Browser menolak menyimpan data. Percakapan ini hilang saat tab ditutup.</Strip>}
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Percakapan dan pengaturan" className="hidden w-72 shrink-0 border-r border-line p-3 lg:block">
          {sidePanel}
        </aside>
        <main className="flex min-w-0 flex-1 flex-col">
          <ChatView onMenu={(id) => setPanel({ show: 'thread', id })} onExample={(text) => composer.current?.fill(text)} />
          {signedOut ? (
            <div className="mx-auto w-full max-w-md px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <p className="pb-2 text-sm text-muted">Sesi berakhir. Masuk lagi untuk melanjutkan.</p>
              <SignInForm onSubmit={(passcode) => store.signIn(passcode)} />
            </div>
          ) : (
            <>
              <BudgetNotice onOpen={() => setPanel({ show: 'settings', tab: 'cost' })} />
              {/* The draft is known only once the storage has been read. */}
              {ready ? <Composer ref={composer} /> : <div className="h-28" />}
            </>
          )}
        </main>
      </div>
      {panel?.show === 'threads' && (
        <Sheet title="Percakapan" side="left" onClose={close}>
          {sidePanel}
        </Sheet>
      )}
      {panel?.show === 'status' && <ConnectionSheet onClose={close} />}
      {panel?.show === 'settings' && <SettingsSheet initialTab={panel.tab} onClose={close} onSignedOut={onSignedOut} />}
      {panel?.show === 'thread' && <ThreadSheet id={panel.id} onClose={close} />}
      {confirmation && <DeepDialog confirmation={confirmation} />}
    </div>
  );
}
