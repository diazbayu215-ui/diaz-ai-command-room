'use client';

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { RoomState, RoomStore } from '@/lib/client/room-store';
import type { PublicConfig } from '@/types/api';

interface Room {
  store: RoomStore;
  config: PublicConfig;
}

const RoomContext = createContext<Room | null>(null);

export function RoomProvider({ store, config, children }: Room & { children: ReactNode }) {
  const room = useMemo(() => ({ store, config }), [store, config]);
  return <RoomContext value={room}>{children}</RoomContext>;
}

export function useRoom(): Room {
  const room = useContext(RoomContext);
  if (!room) throw new Error('useRoom needs a RoomProvider');
  return room;
}

/** Redraws the component only when the selected part changes. */
export function useRoomState<T>(select: (state: RoomState) => T): T {
  const { store } = useRoom();
  const read = () => select(store.getState());
  return useSyncExternalStore(store.subscribe, read, read);
}

/** The readable name of a model. */
export function useModelLabel(): (id: string) => string {
  const { config } = useRoom();
  return (id) => config.models.find((model) => model.id === id)?.label ?? id;
}

/** The command of the open conversation that is being worked on, if any. */
export function useBusyTurn(): string | null {
  return useRoomState((state) => state.turns.find((turn) => state.connections[turn.id])?.id ?? null);
}
