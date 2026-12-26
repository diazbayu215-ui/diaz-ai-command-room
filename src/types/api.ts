import type { AgentId, ModelPrice, ModelSelection, ModelSpec, RunMode } from './agents';
import type { CostEstimate, SafeError, StepId, StepUsage, UsageSnapshot } from './run';

export type ProviderState = 'connected' | 'demo' | 'not_configured' | 'error' | 'checking';

export interface ProviderStatus {
  agent: AgentId;
  state: ProviderState;
  model: string;
  modelLabel?: string;
  error?: SafeError;
  checkedAt: string;
}

export interface PublicConfig {
  demo: boolean;
  /** Whether Diaz had to sign in. */
  passcode: boolean;
  configured: Record<AgentId, boolean>;
  models: (ModelSpec & { price: ModelPrice | null })[];
  defaults: {
    models: ModelSelection;
    maxOutputTokens: Record<AgentId, number>;
  };
  budget: { dailyUsd: number; monthlyUsd: number; warningRatio: number; timezone: string };
  searchPrice: { usdPerThousand: number; source: string; checkedAt: string } | null;
  usageStore: { kind: 'file' | 'redis' | 'memory'; durable: boolean };
  limits: { commandChars: number; attachmentBytes: number; attachments: number };
}

export interface UsageEntry extends StepUsage {
  id: string;
  at: string;
  day: string;
  month: string;
  /** All attempts at one command share a turn, so retries count towards the same job. */
  turnId: string;
  mode: RunMode;
  step: StepId;
  agent: AgentId;
  model: string;
}

export interface UsageReport {
  snapshot: UsageSnapshot;
  byAgent: Record<AgentId, { costUsd: number; calls: number; input: number; output: number; searches: number }>;
  /** The last 14 days, oldest first, days without use included. */
  byDay: { day: string; claudeUsd: number; geminiUsd: number }[];
  /** Newest first. */
  recent: UsageEntry[];
  /** Real average of finished runs, per mode; absent until such a run exists. */
  averages: Partial<Record<RunMode, { costUsd: number; runs: number }>>;
}

/** What Diaz has to agree to before a DEEP REVIEW starts. */
export interface DeepConfirmation {
  estimate: CostEstimate;
  /** Real average of earlier DEEP REVIEW runs; null until there is one. */
  average: { costUsd: number; runs: number } | null;
  snapshot: UsageSnapshot;
  demo: boolean;
}

export interface ApiErrorBody {
  error: SafeError;
  confirmation?: DeepConfirmation;
}
