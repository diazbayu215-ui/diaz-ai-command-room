import type { AppSettings, StoredFile, Thread, Turn } from '@/types/chat';

/** What the room needs from a place to keep conversations. */
export interface RoomStorage {
  close(): void;
  /** Most recently used first. */
  listThreads(): Promise<Thread[]>;
  saveThread(thread: Thread): Promise<void>;
  /** Removes the conversation with all its turns and files. */
  deleteThread(id: string): Promise<void>;
  /** Oldest first. */
  listTurns(threadId: string): Promise<Turn[]>;
  /** Work that was going on when the app was closed. */
  runningTurns(): Promise<Turn[]>;
  saveTurn(turn: Turn): Promise<void>;
  saveFiles(files: readonly StoredFile[]): Promise<void>;
  filesOf(turnId: string): Promise<StoredFile[]>;
  readSettings(): Promise<Partial<AppSettings> | null>;
  saveSettings(settings: Partial<AppSettings>): Promise<void>;
}
