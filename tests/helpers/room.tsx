import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { RoomProvider } from '@/components/room-context';
import { readServerConfig } from '@/config/env';
import type { RoomApi } from '@/lib/client/api';
import { RoomStore } from '@/lib/client/room-store';
import { publicConfig } from '@/lib/server/public-config';
import { MemoryStorage } from '@/lib/storage/memory';
import type { PublicConfig } from '@/types/api';
import type { AppSettings, Thread, Turn } from '@/types/chat';
import type { RunEvent } from '@/types/run';
import { AT } from './runs';

export const liveConfig = (): PublicConfig =>
  publicConfig(readServerConfig({ ANTHROPIC_API_KEY: 'sk-ant-test', GEMINI_API_KEY: 'AIzaTest', APP_PASSCODE: 'kata-sandi', SESSION_SECRET: 's'.repeat(40) }));

/** An answer of the server; without a last event the connection simply stays open. */
export function streamOf(events: RunEvent[]): Response {
  const text = events.map((event, index) => `data: ${JSON.stringify({ ...event, seq: index + 1 })}\n\n`).join('');
  const body = new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(new TextEncoder().encode(text)) });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

const never = () => new Promise<never>(() => undefined);

export async function renderRoom(
  ui: ReactNode,
  options: { turns?: Turn[]; thread?: Partial<Thread>; settings?: Partial<AppSettings>; api?: Partial<RoomApi>; config?: PublicConfig; storageFails?: boolean } = {},
) {
  const config = options.config ?? liveConfig();
  const storage = new MemoryStorage();
  const turns = options.turns ?? [];
  if (turns.length > 0 || options.thread) {
    await storage.saveThread({ id: 'thread-1', title: 'Orange peel', createdAt: AT, updatedAt: AT, notes: [], ...options.thread });
    for (const turn of turns) await storage.saveTurn(turn);
  }
  await storage.saveSettings({ lastThreadId: 'thread-1', ...options.settings });
  // The network is the only thing that is replaced; the store and the components are the real ones.
  const api: RoomApi = {
    startRun: vi.fn(never),
    resumeRun: vi.fn(never),
    stopRun: vi.fn(async () => 'stopping' as const),
    readStatus: vi.fn(never),
    readUsage: vi.fn(never),
    signIn: vi.fn(never),
    signOut: vi.fn(never),
    ...options.api,
  };
  const openStorage = async () => {
    if (options.storageFails) throw new Error('blocked');
    return storage;
  };
  const store = new RoomStore({ config, api, openStorage });
  await store.start();
  const view = render(
    <RoomProvider store={store} config={config}>
      {ui}
    </RoomProvider>,
  );
  return { store, api, user: userEvent.setup({ applyAccept: false }), ...view };
}
