/** The two independent AI members of the group chat. */
export type AgentId = 'claude' | 'gemini';

/** Who the user asked for. "auto" lets the QUICK router decide. */
export type AgentChoice = AgentId | 'auto';

export type RunMode = 'quick' | 'team' | 'deep' | 'single';

/** Reasoning depth supported by every model in the catalog. */
export type Effort = 'low' | 'medium' | 'high';

export type EffortSetting = Effort | 'auto';

export type SearchSetting = 'auto' | 'on' | 'off';

/** "main" models do the real work, "fast" models handle QUICK mode, briefs and summaries. */
export type ModelSlot = 'claudeMain' | 'claudeFast' | 'geminiMain' | 'geminiFast';

export type ModelSelection = Record<ModelSlot, string>;

export interface ModelSpec {
  id: string;
  provider: AgentId;
  label: string;
  description: string;
  efforts: readonly Effort[];
  /** Hard output cap of the model, reasoning included. */
  maxOutputTokens: number;
  /** Below this cap the provider warns that reasoning may use up the whole answer. */
  recommendedMinOutputTokens?: number;
  /** Claude only: the API may hand a declined request to another Claude model. */
  refusalFallback?: boolean;
  /** Needs a paid API plan. */
  paidOnly?: boolean;
}

export interface TokenRates {
  /** USD per one million tokens. */
  input: number;
  cachedInput: number;
  /** Claude bills cache writes above the input rate; Gemini has no separate rate. */
  cacheWrite?: number;
  output: number;
}

export interface ModelPrice extends TokenRates {
  /** Some models charge more once the whole prompt passes a size. */
  longPrompt?: TokenRates & { aboveTokens: number };
  source: string;
  checkedAt: string;
}
