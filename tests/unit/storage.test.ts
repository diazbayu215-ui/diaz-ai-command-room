import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { newRun } from '@/lib/client/turn-state';
import { RoomDatabase } from '@/lib/storage/database';
import { MemoryStorage } from '@/lib/storage/memory';
import type { StoredFile, Thread, Turn } from '@/types/chat';

const thread = (id: string, updatedAt: string): Thread => ({ id, title: `Judul ${id}`, createdAt: updatedAt, updatedAt, notes: [] });
const turn = (id: string, threadId: string, createdAt: string): Turn => ({
  id,
  threadId,
  createdAt,
  command: `Perintah ${id}`,
  mode: 'team',
  agent: 'auto',
  files: [],
  run: newRun(`run-${id}`, 'team', 'auto'),
});
const file = (id: string, turnId: string, threadId: string): StoredFile => ({
  id,
  turnId,
  threadId,
  kind: 'text',
  name: `${id}.txt`,
  mime: 'text/plain',
  size: 3,
  blob: new Blob(['abc'], { type: 'text/plain' }),
});

let count = 0;

describe.each([
  ['RoomDatabase', () => RoomDatabase.open(`test-${(count += 1)}`)],
  ['MemoryStorage', async () => new MemoryStorage()],
])('%s', (_name, open) => {
  it('lists conversations by last use and turns in order, each thread for itself', async () => {
    const database = await open();
    await database.saveThread(thread('a', '2026-12-26T01:00:00Z'));
    await database.saveThread(thread('b', '2026-12-26T03:00:00Z'));
    await database.saveTurn(turn('t2', 'a', '2026-12-26T01:02:00Z'));
    await database.saveTurn(turn('t1', 'a', '2026-12-26T01:01:00Z'));
    await database.saveTurn(turn('t3', 'b', '2026-12-26T03:00:00Z'));
    expect((await database.listThreads()).map((item) => item.id)).toEqual(['b', 'a']);
    expect((await database.listTurns('a')).map((item) => item.id)).toEqual(['t1', 't2']);
  });

  it('deletes a conversation completely, and nothing else', async () => {
    const database = await open();
    for (const id of ['a', 'b']) {
      await database.saveThread(thread(id, '2026-12-26T01:00:00Z'));
      await database.saveTurn(turn(`t-${id}`, id, '2026-12-26T01:00:00Z'));
      await database.saveFiles([file(`f-${id}`, `t-${id}`, id)]);
    }
    await database.deleteThread('a');
    expect((await database.listThreads()).map((item) => item.id)).toEqual(['b']);
    expect(await database.listTurns('a')).toEqual([]);
    expect(await database.filesOf('t-a')).toEqual([]);
    expect((await database.filesOf('t-b')).map((item) => item.name)).toEqual(['f-b.txt']);
  });

  it('finds turns that were still running when the app was closed', async () => {
    const database = await open();
    const done = turn('t1', 'a', '2026-12-26T01:00:00Z');
    done.run.status = 'completed';
    await database.saveTurn(done);
    await database.saveTurn(turn('t2', 'b', '2026-12-26T02:00:00Z'));
    expect((await database.runningTurns()).map((item) => item.id)).toEqual(['t2']);
  });

  it('keeps settings', async () => {
    const database = await open();
    expect(await database.readSettings()).toBeNull();
    await database.saveSettings({ mode: 'deep' });
    expect(await database.readSettings()).toEqual({ mode: 'deep' });
  });
});

describe('RoomDatabase', () => {
  it('survives closing the app', async () => {
    const name = `test-${(count += 1)}`;
    const first = await RoomDatabase.open(name);
    await first.saveThread(thread('a', '2026-12-26T01:00:00Z'));
    first.close();
    expect(await (await RoomDatabase.open(name)).listThreads()).toHaveLength(1);
  });
});
