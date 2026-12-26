import type { ServerConfig } from '@/config/env';
import { findModel } from '@/config/models';
import { findPrice } from '@/config/pricing';
import { budgetOf, inputsOf, isUtilityStep } from '@/lib/orchestrator/plan';
import type { AgentId, ModelSelection } from '@/types/agents';
import type { AttachmentInput, CostEstimate, StepId } from '@/types/run';
import { ratesFor } from './cost';

/** Role prompt, step instructions and formatting around the shared text. */
const PROMPT_OVERHEAD_TOKENS = 2_500;
/** An image is scaled down to at most 1568 px per side before upload. */
const IMAGE_TOKENS = 3_300;
/** Providers read a PDF page as text plus a picture of the page. */
const PDF_PAGE_TOKENS = 5_000;
const PDF_BYTES_PER_HIDDEN_PAGE = 25_000;
const PDF_MAX_PAGES = 600;
/** The number of searches is up to Gemini; more than this in one answer is unusual. */
const SEARCHES_PER_STEP = 8;

/** Deliberately high: real tokenizers usually need fewer tokens than this. */
export function estimateTokens(text: string): number {
  let ascii = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) < 128) ascii += 1;
  }
  return Math.ceil(ascii / 2.5 + (text.length - ascii) * 1.5);
}

function pdfPages(base64: string): number {
  const bytes = Buffer.from(base64, 'base64');
  const visible = bytes.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  const pages = visible || Math.ceil(bytes.length / PDF_BYTES_PER_HIDDEN_PAGE);
  return Math.min(PDF_MAX_PAGES, Math.max(1, pages));
}

export function attachmentTokens(attachment: AttachmentInput): number {
  switch (attachment.kind) {
    case 'image':
      return IMAGE_TOKENS;
    case 'pdf':
      return pdfPages(attachment.data) * PDF_PAGE_TOKENS;
    case 'text':
      return estimateTokens(attachment.text);
  }
}

export interface EstimateInput {
  plan: readonly StepId[];
  models: ModelSelection;
  maxOutputTokens: Record<AgentId, number>;
  /** Command, shared context and attachments; every step reads them. */
  sharedTokens: number;
  /** Sizes of results that already exist, so those steps are not paid for again. */
  prior: Partial<Record<StepId, number>>;
  searchPossible: boolean;
  fast?: boolean;
  /** Agents that may write the brief or the summary; the second one steps in when the first fails. */
  utilityAgents?: readonly AgentId[];
  /** Text that only one step reads, such as old turns that are being summarised. */
  extraTokens?: Partial<Record<StepId, number>>;
}

/**
 * The most a run can cost: every remaining step writes as much as it is allowed to, and
 * later steps read all of it. Real runs usually stay far below this.
 */
export function estimateRun(input: EstimateInput, config: ServerConfig): CostEstimate {
  const utilityAgents = input.utilityAgents ?? ['claude'];
  const base = { models: input.models, maxOutputTokens: input.maxOutputTokens, fast: input.fast ?? false };
  const calls = input.plan
    .filter((step) => input.prior[step] === undefined)
    .flatMap((step) => (isUtilityStep(step) ? utilityAgents : utilityAgents.slice(0, 1)).map((utilityAgent) => ({ step, utilityAgent })));
  const unpriced = new Set<string>();
  const steps: CostEstimate['steps'] = [];

  for (const { step, utilityAgent } of calls) {
    const options = { ...base, utilityAgent };
    const { provider, model, maxOutputTokens } = budgetOf(step, options);
    const cap = Math.min(maxOutputTokens, findModel(model, config)?.maxOutputTokens ?? maxOutputTokens);
    const earlier = inputsOf(step, input.plan).reduce(
      (sum, id) => sum + (input.prior[id] ?? budgetOf(id, options).maxOutputTokens),
      0,
    );
    const promptTokens = PROMPT_OVERHEAD_TOKENS + input.sharedTokens + earlier + (input.extraTokens?.[step] ?? 0);

    const price = findPrice(model, config);
    let maxUsd = 0;
    if (price) {
      const rates = ratesFor(price, promptTokens);
      maxUsd = (promptTokens * Math.max(rates.input, rates.cacheWrite ?? 0) + cap * rates.output) / 1_000_000;
    } else {
      unpriced.add(model);
    }
    if (provider === 'gemini' && input.searchPossible && !isUtilityStep(step) && config.searchPrice) {
      maxUsd += (SEARCHES_PER_STEP * config.searchPrice.usdPerThousand) / 1_000;
    }
    steps.push({ step, model, maxUsd });
  }

  return { maxUsd: steps.reduce((sum, item) => sum + item.maxUsd, 0), unpricedModels: [...unpriced], steps };
}
