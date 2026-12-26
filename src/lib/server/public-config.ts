import 'server-only';
import { LIMITS } from '@/config/app';
import type { ServerConfig } from '@/config/env';
import { listModels } from '@/config/models';
import { findPrice } from '@/config/pricing';
import type { PublicConfig } from '@/types/api';

/** The part of the configuration the browser may see. Every field is picked by hand, so nothing slips through. */
export function publicConfig(config: ServerConfig): PublicConfig {
  const { dailyUsd, monthlyUsd, warningRatio, timezone } = config.budget;
  return {
    demo: config.demo,
    passcode: config.auth.passcode !== null,
    configured: { claude: config.demo || config.keys.claude !== null, gemini: config.demo || config.keys.gemini !== null },
    models: listModels(config).map((model) => ({ ...model, price: findPrice(model.id, config) })),
    defaults: { models: { ...config.models }, maxOutputTokens: { ...config.maxOutputTokens } },
    budget: { dailyUsd, monthlyUsd, warningRatio, timezone },
    searchPrice: config.searchPrice,
    usageStore: { kind: config.usage.kind, durable: config.usage.kind !== 'memory' },
    limits: { commandChars: LIMITS.commandChars, attachmentBytes: LIMITS.attachmentBytes, attachments: LIMITS.attachments },
  };
}
