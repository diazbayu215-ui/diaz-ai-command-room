import type { AgentChoice, AgentId, EffortSetting, ModelSelection, RunMode, SearchSetting } from './agents';

/** Every unit of work the orchestrator can execute, in no particular order. */
export type StepId =
  | 'context'
  | 'brief'
  | 'claude.answer'
  | 'gemini.answer'
  | 'claude.analysis'
  | 'gemini.analysis'
  | 'gemini.critique'
  | 'claude.response'
  | 'claude.final';

export type StepOwner = AgentId | 'system';

export type Complexity = 'sederhana' | 'sedang' | 'kompleks';

/** What the system understood before any agent started working (stage 2). */
export interface TaskBrief {
  goal: string;
  context: string[];
  constraints: string[];
  expectedOutput: string;
  complexity: Complexity;
  workItems: string[];
  claudeSpecialist: string;
  geminiSpecialist: string;
  needsSearch: boolean;
  /** Real-world actions the command implies; the app never performs them. */
  sensitiveActions: string[];
  /** "model" when an AI wrote the brief, "heuristic" when simple rules did. */
  origin: 'model' | 'heuristic';
}

export interface Dissent {
  topic: string;
  claude: string;
  gemini: string;
  consequence: string;
}

export interface Source {
  title: string;
  url: string;
}

export interface TokenUsage {
  /** Uncached prompt tokens. */
  input: number;
  cachedInput: number;
  cacheWrite: number;
  /** Visible answer plus reasoning; both are billed as output. */
  output: number;
  /** The reasoning share of `output`, when the provider reports it. */
  reasoning: number;
  searches: number;
}

export interface ModelUsage extends TokenUsage {
  model: string;
}

export interface StepUsage extends TokenUsage {
  costUsd: number;
  /** False when a model had no configured price, so the cost is incomplete. */
  priced: boolean;
  /** True when the call was cut off and the provider sent no final count. */
  estimated: boolean;
}

export type FinishReason = 'complete' | 'truncated';

export interface StepResult {
  step: StepId;
  owner: StepOwner;
  text: string;
  /** The model that really answered; differs from requestedModel after a refusal fallback. */
  model: string;
  requestedModel: string;
  demo: boolean;
  startedAt: string;
  durationMs: number;
  finish: FinishReason;
  usage: StepUsage;
  sources: Source[];
  searchQueries: string[];
  /** Google requires its own search suggestions to be shown next to grounded answers. */
  searchSuggestions?: string;
  notices: string[];
  brief?: TaskBrief;
  dissent?: Dissent[];
}

export type ErrorCode =
  | 'AUTH_FAILED'
  | 'MODEL_NOT_FOUND'
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED'
  | 'OVERLOADED'
  | 'PROVIDER_ERROR'
  | 'INVALID_REQUEST'
  | 'TOO_LARGE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'REFUSED'
  | 'EMPTY_RESPONSE'
  | 'STOPPED'
  | 'NOT_CONFIGURED'
  | 'BUDGET_EXCEEDED'
  | 'UNPRICED_MODEL'
  | 'DEEP_CONFIRMATION_REQUIRED'
  | 'AUTH_REQUIRED'
  | 'AUTH_NOT_CONFIGURED'
  | 'WRONG_PASSCODE'
  | 'FORBIDDEN_ORIGIN'
  | 'TOO_MANY_REQUESTS'
  | 'TOO_MANY_RUNS'
  | 'RUN_NOT_FOUND'
  | 'CONFIG_INVALID'
  | 'INTERNAL';

/** An error that is safe to show: no provider payloads, headers or credentials. */
export interface SafeError {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}

export interface ContextSummary {
  text: string;
  /** Turns already folded into the summary; they are not sent again. */
  coveredTurnIds: string[];
  updatedAt: string;
}

export interface ContextTurn {
  id: string;
  command: string;
  answer: string;
  at: string;
}

export interface ContextInput {
  summary?: ContextSummary;
  turns: ContextTurn[];
  preferences: string;
  notes: string[];
}

export type AttachmentInput =
  | { kind: 'image'; name: string; mime: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
  | { kind: 'pdf'; name: string; mime: 'application/pdf'; data: string }
  | { kind: 'text'; name: string; mime: string; text: string };

export interface RunSettings {
  models: ModelSelection;
  effort: EffortSetting;
  search: SearchSetting;
  maxOutputTokens: Record<AgentId, number>;
  /** Extra standing instructions Diaz wrote for each agent. */
  instructions: Record<AgentId, string>;
}

export interface RunRequest {
  runId: string;
  threadId: string;
  turnId: string;
  command: string;
  mode: RunMode;
  agent: AgentChoice;
  context: ContextInput;
  attachments: AttachmentInput[];
  settings: RunSettings;
  /** Results that already succeeded; a retry or a continuation skips them. */
  prior: StepResult[];
  /** Diaz saw the cost estimate and agreed to DEEP REVIEW. */
  deepConfirmed: boolean;
  /** Personal limits; the server applies whichever is lower. */
  limits: { dailyUsd?: number; monthlyUsd?: number };
  /** What this browser remembers; it fills the gap when a server restart lost the numbers. */
  clientUsage: KnownSpending;
}

export interface KnownSpending {
  day: string;
  dayUsd: number;
  month: string;
  monthUsd: number;
}

export interface CostEstimate {
  maxUsd: number;
  unpricedModels: string[];
  steps: { step: StepId; model: string; maxUsd: number }[];
}

export interface UsageSnapshot {
  day: string;
  month: string;
  dayUsd: number;
  monthUsd: number;
  dayLimitUsd: number;
  monthLimitUsd: number;
  /** Highest share of either limit, 0..1 and beyond. */
  ratio: number;
  level: 'ok' | 'warning' | 'exceeded';
  durable: boolean;
}

export type ActivityPhase = 'thinking' | 'searching' | 'writing';

export type RunOutcome = 'completed' | 'partial' | 'failed' | 'stopped';

/** "both" is only ever reported when both providers really delivered an answer. */
export type Collaboration = 'both' | 'single' | 'none';

export type RunEvent =
  | {
      type: 'run.started';
      runId: string;
      mode: RunMode;
      agent: AgentChoice;
      plan: StepId[];
      demo: boolean;
      routingReason?: string;
      estimate: CostEstimate;
      at: string;
    }
  | { type: 'step.started'; step: StepId; owner: StepOwner; model: string; demo: boolean; at: string }
  | { type: 'step.activity'; step: StepId; phase: ActivityPhase; detail?: string }
  | { type: 'step.delta'; step: StepId; text: string }
  | { type: 'step.completed'; step: StepId; result: StepResult }
  | { type: 'step.failed'; step: StepId; error: SafeError; usage?: StepUsage; at: string }
  | { type: 'context.updated'; summary: ContextSummary }
  | { type: 'usage'; snapshot: UsageSnapshot }
  /** The host's time limit is near; the browser continues with the finished steps in a new request. */
  | { type: 'run.yielded'; costUsd: number; at: string }
  | {
      type: 'run.finished';
      outcome: RunOutcome;
      collaboration: Collaboration;
      missing: AgentId[];
      costUsd: number;
      error?: SafeError;
      at: string;
    };

/** Events carry a sequence number so a phone that lost its connection can resume. */
export type SequencedEvent = RunEvent & { seq: number };
