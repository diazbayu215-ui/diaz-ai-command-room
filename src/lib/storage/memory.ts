import type { AppSettings, StoredFile, Thread, Turn } from '@/types/chat';
import type { RoomStorage } from './storage';

/** Stands in when the browser refuses IndexedDB, for example in some private windows. Nothing outlives the tab. */
export class MemoryStorage implements RoomStorage {
  private readonly threads = new Map<string, Thread>();
  private readonly turns = new Map<string, Turn>();
  private readonly files = new Map<string, StoredFile>();
  private settings: Partial<AppSettings> | null = null;

  close(): void {}

  async listThreads(): Promise<Thread[]> {
    return [...this.threads.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async saveThread(thread: Thread): Promise<void> {
    this.threads.set(thread.id, thread);
  }

  async deleteThread(id: string): Promise<void> {
    this.threads.delete(id);
    for (const store of [this.turns, this.files]) {
      for (const [key, value] of store) if (value.threadId === id) store.delete(key);
    }
  }

  async listTurns(threadId: string): Promise<Turn[]> {
    return [...this.turns.values()]
      .filter((turn) => turn.threadId === threadId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async runningTurns(): Promise<Turn[]> {
    return [...this.turns.values()].filter((turn) => turn.run.status === 'running');
  }

  async saveTurn(turn: Turn): Promise<void> {
    this.turns.set(turn.id, turn);
  }

  async saveFiles(files: readonly StoredFile[]): Promise<void> {
    for (const file of files) this.files.set(file.id, file);
  }

  async filesOf(turnId: string): Promise<StoredFile[]> {
    return [...this.files.values()].filter((file) => file.turnId === turnId);
  }

  async readSettings(): Promise<Partial<AppSettings> | null> {
    return this.settings;
  }

  async saveSettings(settings: Partial<AppSettings>): Promise<void> {
    this.settings = settings;
  }
}
