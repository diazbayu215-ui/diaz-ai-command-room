import type { AgentChoice, AgentId, EffortSetting, ModelSelection, RunMode, SearchSetting } from './agents';
import type {
  ActivityPhase,
  Collaboration,
  ContextSummary,
  KnownSpending,
  RunOutcome,
  SafeError,
  StepId,
  StepOwner,
  StepResult,
} from './run';

/** One conversation. Its turns and files are stored separately. */
export interface Thread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** What older turns were folded into, so they are not sent again. */
  summary?: ContextSummary;
  /** Session memory: facts Diaz pinned for this conversation. */
  notes: string[];
}

/** One step of the work as the chat shows it. */
export interface StepView {
  step: StepId;
  owner: StepOwner;
  status: 'running' | 'done' | 'failed';
  model: string;
  startedAt: string;
  endedAt?: string;
  phase?: ActivityPhase;
  detail?: string;
  /** What has been written so far; after completion the result holds the text. */
  text: string;
  result?: StepResult;
  error?: SafeError;
}

/** "interrupted" means the browser lost track of the run and the server no longer knows it. */
export type TurnStatus = 'running' | 'interrupted' | RunOutcome;

/** Everything known about the work on one command, built only from events of the server. */
export interface TurnRun {
  /** The current or last attempt. */
  runId: string;
  /** Last event seen of that attempt; reconnecting continues right after it. */
  lastSeq: number;
  status: TurnStatus;
  mode: RunMode;
  agent: AgentChoice;
  plan: StepId[];
  demo: boolean;
  routingReason?: string;
  steps: Partial<Record<StepId, StepView>>;
  collaboration?: Collaboration;
  missing: AgentId[];
  /** Cost of earlier attempts, and of all attempts together. */
  earlierUsd: number;
  costUsd: number;
  /** The server handed the rest of the work back; a new attempt continues it. */
  yielded: boolean;
  error?: SafeError;
  finishedAt?: string;
}

export interface FileInfo {
  id: string;
  kind: 'image' | 'pdf' | 'text';
  name: string;
  mime: string;
  size: number;
}

/** A file waiting in the composer. */
export interface DraftFile extends FileInfo {
  blob: Blob;
}

export interface StoredFile extends DraftFile {
  turnId: string;
  threadId: string;
}

/** One command of Diaz and everything that came out of it. */
export interface Turn {
  id: string;
  threadId: string;
  createdAt: string;
  /** Exactly as typed, mentions included. */
  command: string;
  /** What was selected in the composer. */
  mode: RunMode;
  agent: AgentChoice;
  files: FileInfo[];
  run: TurnRun;
}

export interface AppSettings {
  mode: RunMode;
  agent: AgentChoice;
  /** Only what Diaz changed; everything else follows the server. */
  models: Partial<ModelSelection>;
  maxOutputTokens: Partial<Record<AgentId, number>>;
  effort: EffortSetting;
  search: SearchSetting;
  instructions: Record<AgentId, string>;
  preferences: string;
  limits: { dailyUsd?: number; monthlyUsd?: number };
  known: KnownSpending;
  lastThreadId: string | null;
  /** Text that was typed but not sent yet. */
  draft: string;
}
