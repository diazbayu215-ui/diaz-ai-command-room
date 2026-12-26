import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlockParam,
  BetaMessage,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { estimateTokens } from '@/lib/usage/estimate';
import type { AttachmentInput, ModelUsage } from '@/types/run';
import { providerSafeError, toProviderError, withDeadline } from './errors';
import { estimatePrompt, textAttachment } from './parts';
import { ProviderError, type AgentProvider, type PromptPart, type ProviderRequest, type ProviderResult } from './provider';

/** Streams a short title for each thing the model is thinking about, which feeds the activity line. */
const THINKING_TITLES = 'thinking-display-titles-2026-12-01';
/** Lets another Claude model finish a request that the chosen model declines. */
const REFUSAL_FALLBACK = 'server-side-fallback-2026-07-01';

const CHECK_TIMEOUT_MS = 10_000;

interface ClaudeOptions {
  apiKey: string;
  baseUrl: string;
  maxRetries?: number;
  /** Not every model has a refusal fallback; asking for one where there is none is an error. */
  refusalFallback: (model: string) => boolean;
}

function attachmentBlock(attachment: AttachmentInput): BetaContentBlockParam {
  switch (attachment.kind) {
    case 'image':
      return { type: 'image', source: { type: 'base64', media_type: attachment.mime, data: attachment.data } };
    case 'pdf':
      return {
        type: 'document',
        title: attachment.name,
        source: { type: 'base64', media_type: attachment.mime, data: attachment.data },
      };
    case 'text':
      return { type: 'text', text: textAttachment(attachment.name, attachment.text) };
  }
}

function contentBlock(part: PromptPart): BetaContentBlockParam {
  if (part.type === 'attachment') return attachmentBlock(part.attachment);
  return part.reusable
    ? { type: 'text', text: part.text, cache_control: { type: 'ephemeral' } }
    : { type: 'text', text: part.text };
}

function textOf(message: BetaMessage): string {
  return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}

/** `iterations` lists every billed attempt; without it there was only one. */
function usageOf(message: BetaMessage, requestedModel: string): ModelUsage[] {
  const { usage } = message;
  const reasoning = usage.output_tokens_details?.thinking_tokens ?? 0;
  const attempts = (usage.iterations ?? []).filter((item) => item.type === 'message' || item.type === 'fallback_message');
  if (attempts.length === 0) {
    return [
      {
        model: requestedModel,
        input: usage.input_tokens,
        cachedInput: usage.cache_read_input_tokens ?? 0,
        cacheWrite: usage.cache_creation_input_tokens ?? 0,
        output: usage.output_tokens,
        reasoning,
        searches: 0,
      },
    ];
  }
  return attempts.map((attempt, index) => ({
    // The API may answer with a dated name; prices are configured under the requested one.
    model: attempt.type === 'fallback_message' ? attempt.model : requestedModel,
    input: attempt.input_tokens,
    cachedInput: attempt.cache_read_input_tokens,
    cacheWrite: attempt.cache_creation_input_tokens,
    output: attempt.output_tokens,
    reasoning: index === attempts.length - 1 ? reasoning : 0,
    searches: 0,
  }));
}

export class ClaudeAgent implements AgentProvider {
  readonly agent = 'claude';
  readonly demo = false;
  private readonly client: Anthropic;

  constructor(private readonly options: ClaudeOptions) {
    // Everything is passed explicitly, so ANTHROPIC_* variables of other tools never apply.
    this.client = new Anthropic({
      apiKey: options.apiKey,
      authToken: null,
      baseURL: options.baseUrl,
      maxRetries: options.maxRetries ?? 2,
      logLevel: 'off',
    });
  }

  async run(request: ProviderRequest): Promise<ProviderResult> {
    const deadline = withDeadline(request.signal, request.timeoutMs);
    const fallback = this.options.refusalFallback(request.model);
    const stream = this.client.beta.messages.stream(
      {
        model: request.model,
        max_tokens: request.maxOutputTokens,
        system: [{ type: 'text', text: request.system }],
        messages: [{ role: 'user', content: request.parts.map(contentBlock) }],
        thinking: { type: 'adaptive', display: 'titles' },
        output_config: {
          effort: request.effort,
          ...(request.jsonSchema ? { format: { type: 'json_schema' as const, schema: request.jsonSchema } } : {}),
        },
        betas: fallback ? [THINKING_TITLES, REFUSAL_FALLBACK] : [THINKING_TITLES],
        ...(fallback ? { fallbacks: 'default' as const } : {}),
      },
      { signal: deadline.signal },
    );

    let accepted = false;
    let written = '';
    let phase: 'thinking' | 'writing' | null = null;
    stream.on('connect', () => {
      accepted = true;
    });
    stream.on('thinking', (title) => {
      // Empty titles are keep-alive signals.
      const detail = title.trim();
      if (!detail) return;
      phase = 'thinking';
      request.onActivity?.('thinking', detail);
    });
    stream.on('text', (text) => {
      if (phase !== 'writing') {
        phase = 'writing';
        request.onActivity?.('writing');
      }
      written += text;
      request.onText?.(text);
    });

    let message: BetaMessage;
    try {
      message = await stream.finalMessage();
    } catch (error) {
      const cause = deadline.cause();
      if (!accepted && !cause) throw toProviderError('claude', error);
      // Interrupted while it was working: the tokens so far are billed, but nobody sends the count.
      const started = stream.currentMessage?.usage;
      const usage: ModelUsage = {
        model: request.model,
        input: started?.input_tokens ?? estimatePrompt(request),
        cachedInput: started?.cache_read_input_tokens ?? 0,
        cacheWrite: started?.cache_creation_input_tokens ?? 0,
        output: Math.max(started?.output_tokens ?? 0, estimateTokens(written)),
        reasoning: 0,
        searches: 0,
      };
      throw toProviderError('claude', error, { cause, usage: [usage], estimated: true });
    }

    const usage = usageOf(message, request.model);
    const text = textOf(message);
    const fail = (code: Parameters<typeof providerSafeError>[1], explanation?: string) =>
      new ProviderError(providerSafeError('claude', code, explanation), usage);
    switch (message.stop_reason) {
      case 'refusal':
        throw fail('REFUSED');
      case 'schema_enforcement_failed':
        throw fail('PROVIDER_ERROR');
      default:
        break;
    }
    const complete = message.stop_reason === 'end_turn' || message.stop_reason === 'stop_sequence';
    if (!text.trim()) {
      if (message.stop_reason === 'model_context_window_exceeded') throw fail('TOO_LARGE');
      throw message.stop_reason === 'max_tokens'
        ? fail('EMPTY_RESPONSE', 'Claude menghabiskan jatah token untuk berpikir. Naikkan maksimal token Claude di Pengaturan.')
        : fail('EMPTY_RESPONSE');
    }

    const answeredBy = usage.at(-1)?.model ?? request.model;
    return {
      text,
      model: answeredBy,
      usage,
      finish: complete ? 'complete' : 'truncated',
      sources: [],
      searchQueries: [],
      notices:
        answeredBy === request.model
          ? []
          : [`Dijawab oleh ${answeredBy}, karena ${request.model} menolak permintaan ini (pengalihan otomatis Anthropic).`],
    };
  }

  async check(model: string): Promise<void> {
    try {
      await this.client.models.retrieve(model, {}, { timeout: CHECK_TIMEOUT_MS, maxRetries: 0 });
    } catch (error) {
      throw toProviderError('claude', error);
    }
  }
}
