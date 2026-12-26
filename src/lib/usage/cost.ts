import type { ServerConfig } from '@/config/env';
import { findPrice } from '@/config/pricing';
import type { ModelPrice, TokenRates } from '@/types/agents';
import type { ModelUsage, TokenUsage } from '@/types/run';

export function emptyUsage(): TokenUsage {
  return { input: 0, cachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0, searches: 0 };
}

export function addUsage(parts: readonly TokenUsage[]): TokenUsage {
  return parts.reduce<TokenUsage>(
    (total, part) => ({
      input: total.input + part.input,
      cachedInput: total.cachedInput + part.cachedInput,
      cacheWrite: total.cacheWrite + part.cacheWrite,
      output: total.output + part.output,
      reasoning: total.reasoning + part.reasoning,
      searches: total.searches + part.searches,
    }),
    emptyUsage(),
  );
}

/** Picks the rate card for a prompt of this size; cached tokens count towards the size. */
export function ratesFor(price: ModelPrice, promptTokens: number): TokenRates {
  return price.longPrompt && promptTokens > price.longPrompt.aboveTokens ? price.longPrompt : price;
}

/** Real cost of one or more provider calls. A call may involve several models after a refusal fallback. */
export function costOf(calls: readonly ModelUsage[], config: ServerConfig): { costUsd: number; priced: boolean } {
  let costUsd = 0;
  let priced = true;
  for (const call of calls) {
    const promptTokens = call.input + call.cachedInput + call.cacheWrite;
    if (promptTokens + call.output > 0) {
      const price = findPrice(call.model, config);
      if (price) {
        const rates = ratesFor(price, promptTokens);
        costUsd +=
          (call.input * rates.input +
            call.cachedInput * rates.cachedInput +
            call.cacheWrite * (rates.cacheWrite ?? rates.input) +
            call.output * rates.output) /
          1_000_000;
      } else {
        priced = false;
      }
    }
    if (call.searches > 0) {
      if (config.searchPrice) costUsd += (call.searches * config.searchPrice.usdPerThousand) / 1_000;
      else priced = false;
    }
  }
  return { costUsd, priced };
}
