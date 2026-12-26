import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AppSettings, StoredFile, Thread, Turn } from '@/types/chat';
import type { RoomStorage } from './storage';

interface RoomSchema extends DBSchema {
  threads: { key: string; value: Thread; indexes: { updatedAt: string } };
  turns: { key: string; value: Turn; indexes: { threadId: string; status: string } };
  files: { key: string; value: StoredFile; indexes: { threadId: string; turnId: string } };
  settings: { key: string; value: Partial<AppSettings> };
}

const SETTINGS_KEY = 'app';

/** Conversations live only in this browser. API keys never get here; the server does not hand them out. */
export class RoomDatabase implements RoomStorage {
  private constructor(private readonly database: IDBPDatabase<RoomSchema>) {}

  static async open(name = 'diaz-room'): Promise<RoomDatabase> {
    const database = await openDB<RoomSchema>(name, 1, {
      upgrade(fresh) {
        fresh.createObjectStore('threads', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
        const turns = fresh.createObjectStore('turns', { keyPath: 'id' });
        turns.createIndex('threadId', 'threadId');
        turns.createIndex('status', 'run.status');
        const files = fresh.createObjectStore('files', { keyPath: 'id' });
        files.createIndex('threadId', 'threadId');
        files.createIndex('turnId', 'turnId');
        fresh.createObjectStore('settings');
      },
      // A newer version of the app in another tab needs this connection out of the way.
      blocking: (_current, _blocked, event) => (event.target as IDBDatabase).close(),
    });
    return new RoomDatabase(database);
  }

  close(): void {
    this.database.close();
  }

  async listThreads(): Promise<Thread[]> {
    return (await this.database.getAllFromIndex('threads', 'updatedAt')).reverse();
  }

  async saveThread(thread: Thread): Promise<void> {
    await this.database.put('threads', thread);
  }

  /** One transaction: everything goes, or nothing does. */
  async deleteThread(id: string): Promise<void> {
    const change = this.database.transaction(['threads', 'turns', 'files'], 'readwrite');
    const turns = change.objectStore('turns');
    const files = change.objectStore('files');
    const [turnIds, fileIds] = await Promise.all([turns.index('threadId').getAllKeys(id), files.index('threadId').getAllKeys(id)]);
    await Promise.all([
      change.objectStore('threads').delete(id),
      ...turnIds.map((key) => turns.delete(key)),
      ...fileIds.map((key) => files.delete(key)),
      change.done,
    ]);
  }

  async listTurns(threadId: string): Promise<Turn[]> {
    const turns = await this.database.getAllFromIndex('turns', 'threadId', threadId);
    return turns.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async runningTurns(): Promise<Turn[]> {
    return this.database.getAllFromIndex('turns', 'status', 'running');
  }

  async saveTurn(turn: Turn): Promise<void> {
    await this.database.put('turns', turn);
  }

  async saveFiles(files: readonly StoredFile[]): Promise<void> {
    const change = this.database.transaction('files', 'readwrite');
    await Promise.all([...files.map((file) => change.store.put(file)), change.done]);
  }

  async filesOf(turnId: string): Promise<StoredFile[]> {
    return this.database.getAllFromIndex('files', 'turnId', turnId);
  }

  async readSettings(): Promise<Partial<AppSettings> | null> {
    return (await this.database.get('settings', SETTINGS_KEY)) ?? null;
  }

  async saveSettings(settings: Partial<AppSettings>): Promise<void> {
    await this.database.put('settings', settings, SETTINGS_KEY);
  }
}
