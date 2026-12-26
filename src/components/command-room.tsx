'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { roomApi } from '@/lib/client/api';
import { keepOnDevice } from '@/lib/client/install';
import { RoomStore } from '@/lib/client/room-store';
import { RoomDatabase } from '@/lib/storage/database';
import type { PublicConfig } from '@/types/api';
import { RoomProvider } from './room-context';
import { RoomLayout } from './room-layout';

/** Connects the room to this browser's storage and to the server. */
export function CommandRoom({ config }: { config: PublicConfig }) {
  const router = useRouter();
  const [store] = useState(() => new RoomStore({ config, api: roomApi, openStorage: () => RoomDatabase.open() }));

  useEffect(() => {
    const refresh = () => {
      void store.refreshStatus(false);
      void store.refreshUsage();
    };
    // The chosen models are known only after the settings have been read.
    void store.start().then(refresh);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    // A stored copy would hide changes during development.
    void keepOnDevice({ offline: process.env.NODE_ENV === 'production' });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      store.close();
    };
  }, [store]);

  return (
    <RoomProvider store={store} config={config}>
      <RoomLayout onSignedOut={() => router.refresh()} />
    </RoomProvider>
  );
}
