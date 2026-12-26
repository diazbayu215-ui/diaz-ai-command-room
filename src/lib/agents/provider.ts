import 'server-only';
import type { AgentId, Effort } from '@/types/agents';
import type { ActivityPhase, AttachmentInput, FinishReason, ModelUsage, SafeError, Source, StepId } from '@/types/run';

export type PromptPart =
  | {
      type: 'text';
      text: string;
      /** Later steps of the same run start with exactly the same parts up to here, so caching pays off. */
      reusable?: boolean;
    }
  | { type: 'attachment'; attachment: AttachmentInput };

export interface ProviderRequest {
  /** What this call is for; only the demo agents act on it. */
  step: StepId;
  model: string;
  system: string;
  parts: PromptPart[];
  effort: Effort;
  /** Upper limit for reasoning and answer together. */
  maxOutputTokens: number;
  /** Lets Gemini use Google Search; ignored by providers without search. */
  search?: boolean;
  /** Asks for JSON that follows this schema instead of free text. */
  jsonSchema?: Record<string, unknown>;
  /** Aborts when Diaz presses Stop. */
  signal: AbortSignal;
  timeoutMs: number;
  onActivity?: (phase: ActivityPhase, detail?: string) => void;
  onText?: (text: string) => void;
}

export interface ProviderResult {
  text: string;
  /** The model that wrote the answer. */
  model: string;
  /** One entry per model that was billed. */
  usage: ModelUsage[];
  finish: FinishReason;
  sources: Source[];
  searchQueries: string[];
  searchSuggestions?: string;
  notices: string[];
}

/** One AI member of the room. Real and demo agents look the same to the orchestrator. */
export interface AgentProvider {
  readonly agent: AgentId;
  readonly demo: boolean;
  run(request: ProviderRequest): Promise<ProviderResult>;
  /** Free check that the key works and the model exists; throws a ProviderError otherwise. */
  check(model: string): Promise<void>;
}

const MARK = Symbol.for('diaz.provider-error');

/** A failed call, reduced to what may be shown, plus what it still cost. */
export class ProviderError extends Error {
  override readonly name = 'ProviderError';
  readonly [MARK] = true;
  constructor(
    readonly safe: SafeError,
    readonly usage: ModelUsage[] = [],
    /** True when the provider sent no final count and the numbers are a lower-bound estimate. */
    readonly estimated = false,
    options?: ErrorOptions,
  ) {
    super(safe.message, options);
  }
}

/**
 * Use this instead of `instanceof`. Next.js gives the page and the API routes their own copy of this module,
 * while they share the agents, so an error may come from a class this copy has never seen.
 */
export function isProviderError(error: unknown): error is ProviderError {
  return typeof error === 'object' && error !== null && MARK in error;
}
