import 'server-only';
import { GoogleGenAI, type Interactions } from '@google/genai';
import { estimateTokens } from '@/lib/usage/estimate';
import type { AttachmentInput, ErrorCode, ModelUsage, Source } from '@/types/run';
import { providerSafeError, toProviderError, withDeadline, type Deadline } from './errors';
import { estimatePrompt, textAttachment } from './parts';
import { isProviderError, ProviderError, type AgentProvider, type PromptPart, type ProviderRequest, type ProviderResult } from './provider';

const CHECK_TIMEOUT_MS = 10_000;
/** After Google refused a search for this key, answer without search for a while instead of asking every time. */
const SEARCH_PAUSE_MS = 60 * 60_000;
const NO_SEARCH_NOTICE =
  'Pencarian Google tidak tersedia untuk kunci API ini, jadi jawaban memakai pengetahuan model saja.';

/** Google answers a search it does not allow with one of these. */
const SEARCH_PROBLEMS: ReadonlySet<ErrorCode> = new Set(['INVALID_REQUEST', 'AUTH_FAILED', 'RATE_LIMITED', 'QUOTA_EXHAUSTED']);
const TRANSIENT: ReadonlySet<ErrorCode> = new Set(['OVERLOADED', 'PROVIDER_ERROR', 'NETWORK']);

interface GeminiOptions {
  apiKey: string;
  baseUrl: string;
  maxRetries?: number;
}

type InputContent = NonNullable<Interactions.UserInputStep['content']>[number];

function attachmentContent(attachment: AttachmentInput): InputContent {
  switch (attachment.kind) {
    case 'image':
      return { type: 'image', data: attachment.data, mime_type: attachment.mime };
    case 'pdf':
      return { type: 'document', data: attachment.data, mime_type: attachment.mime };
    case 'text':
      return { type: 'text', text: textAttachment(attachment.name, attachment.text) };
  }
}

const inputContent = (part: PromptPart): InputContent =>
  part.type === 'text' ? { type: 'text', text: part.text } : attachmentContent(part.attachment);

function streamErrorCode(code: string): 'OVERLOADED' | 'RATE_LIMITED' | 'REFUSED' | 'PROVIDER_ERROR' {
  if (/unavailable|overload|503/i.test(code)) return 'OVERLOADED';
  if (/exhausted|rate|quota|429/i.test(code)) return 'RATE_LIMITED';
  if (/safety|block|prohibit|policy/i.test(code)) return 'REFUSED';
  return 'PROVIDER_ERROR';
}

/** Waits for `work` until the signal fires. Between two tries the SDK sleeps, up to a minute, and hears nothing. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Google sends some refusals as a list. The SDK drops whatever is not an object, and the reason with it. */
async function withoutList(refusal: Response): Promise<Response> {
  let body = await refusal.text();
  try {
    const parsed: unknown = JSON.parse(body);
    if (Array.isArray(parsed)) body = JSON.stringify(parsed[0]);
  } catch {
    // Not JSON: the SDK handles that by itself.
  }
  const { status, statusText, headers } = refusal;
  return new Response(body, { status, statusText, headers });
}

/**
 * A `fetch` that hears the signal until the answer is complete. The SDK hands over a Request, and Next.js
 * would fold the signal into a copy of it; Node.js 22 and 24 forget such a signal once they clean up their
 * memory. Given the parts of the request, the signal stays on the call itself.
 */
const fetchUntil =
  (signal: AbortSignal): typeof fetch =>
  async (input, init) => {
    const request = new Request(input, init);
    const body = request.body && (await request.text());
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body, signal });
    return response.status < 400 ? response : withoutList(response);
  };

/** Collects what arrives on the stream and reports it as it happens. */
class Collector {
  text = '';
  readonly sources = new Map<string, Source>();
  readonly queries: string[] = [];
  suggestions: string | undefined;
  final: Interactions.InteractionCompletedEvent['interaction'] | undefined;
  private thought = '';
  private heading = '';
  private writing = false;

  constructor(private readonly request: ProviderRequest) {}

  take(event: Interactions.InteractionSSEEvent): void {
    if (event.event_type === 'step.start') this.thought = '';
    else if (event.event_type === 'interaction.completed') this.final = event.interaction;
    else if (event.event_type === 'step.delta') this.delta(event.delta);
  }

  private delta(delta: Interactions.StepDelta['delta']): void {
    switch (delta.type) {
      case 'text':
        if (!delta.text) return;
        if (!this.writing) {
          this.writing = true;
          this.request.onActivity?.('writing');
        }
        this.text += delta.text;
        this.request.onText?.(delta.text);
        return;
      case 'thought_summary': {
        // Summaries open with a bold heading, which makes a good one-line status.
        if (delta.content?.type === 'text') this.thought += delta.content.text;
        const heading = [...this.thought.matchAll(/\*\*(.+?)\*\*/g)].at(-1)?.[1]?.trim();
        if (heading && heading !== this.heading) {
          this.heading = heading;
          this.writing = false;
          this.request.onActivity?.('thinking', heading);
        }
        return;
      }
      case 'google_search_call': {
        const queries = delta.arguments.queries ?? [];
        this.queries.push(...queries);
        if (queries.length > 0) {
          this.writing = false;
          this.request.onActivity?.('searching', queries.join(', '));
        }
        return;
      }
      case 'google_search_result':
        for (const result of delta.result) this.suggestions = result.search_suggestions ?? this.suggestions;
        return;
      case 'text_annotation_delta':
        for (const annotation of delta.annotations ?? []) {
          if (annotation.type !== 'url_citation' || !annotation.url || !/^https?:\/\//i.test(annotation.url)) continue;
          this.sources.set(annotation.url, { url: annotation.url, title: annotation.title || new URL(annotation.url).hostname });
        }
        return;
      default:
        return;
    }
  }

  /** The exact count when Google sent one, otherwise a lower-bound estimate. */
  usage(): { usage: ModelUsage; estimated: boolean } {
    const total = this.final?.usage;
    const model = this.request.model;
    if (!total) {
      return {
        estimated: true,
        usage: {
          model,
          input: estimatePrompt(this.request),
          cachedInput: 0,
          cacheWrite: 0,
          output: estimateTokens(this.text),
          reasoning: 0,
          searches: this.queries.length,
        },
      };
    }
    const cachedInput = total.total_cached_tokens ?? 0;
    const reasoning = total.total_thought_tokens ?? 0;
    const searches = total.grounding_tool_count?.find((item) => item.type === 'google_search')?.count;
    return {
      estimated: false,
      usage: {
        model,
        // Google counts cached tokens as part of the prompt, but reasoning apart from the answer.
        input: Math.max(0, (total.total_input_tokens ?? 0) - cachedInput) + (total.total_tool_use_tokens ?? 0),
        cachedInput,
        cacheWrite: 0,
        output: (total.total_output_tokens ?? 0) + reasoning,
        reasoning,
        searches: searches ?? this.queries.length,
      },
    };
  }
}

export class GeminiAgent implements AgentProvider {
  readonly agent = 'gemini';
  readonly demo = false;
  private readonly maxRetries: number;
  private searchPausedUntil = 0;

  constructor(private readonly options: GeminiOptions) {
    this.maxRetries = options.maxRetries ?? 2;
  }

  /** One client per call, because the signal that ends the call is part of its `fetch`. */
  private client(signal: AbortSignal): GoogleGenAI {
    // Set explicitly, so GOOGLE_* variables of other tools cannot switch the client to another backend.
    return new GoogleGenAI({
      apiKey: this.options.apiKey,
      enterprise: false,
      httpOptions: { baseUrl: this.options.baseUrl, fetch: fetchUntil(signal) },
    });
  }

  async run(request: ProviderRequest): Promise<ProviderResult> {
    // One time limit for all tries together.
    const deadline = withDeadline(request.signal, request.timeoutMs);
    if (!request.search) return this.attempt(request, deadline, false, this.maxRetries);
    if (Date.now() < this.searchPausedUntil) return this.withoutSearch(request, deadline);
    try {
      return await this.attempt(request, deadline, true, 0);
    } catch (error) {
      if (!isProviderError(error) || error.usage.length > 0) throw error;
      if (SEARCH_PROBLEMS.has(error.safe.code)) {
        const result = await this.withoutSearch(request, deadline);
        this.searchPausedUntil = Date.now() + SEARCH_PAUSE_MS;
        return result;
      }
      if (TRANSIENT.has(error.safe.code) && this.maxRetries > 0) return this.attempt(request, deadline, true, this.maxRetries);
      throw error;
    }
  }

  private async withoutSearch(request: ProviderRequest, deadline: Deadline): Promise<ProviderResult> {
    const result = await this.attempt(request, deadline, false, this.maxRetries);
    return { ...result, notices: [...result.notices, NO_SEARCH_NOTICE] };
  }

  private async attempt(request: ProviderRequest, deadline: Deadline, search: boolean, maxRetries: number): Promise<ProviderResult> {
    const received = new Collector(request);
    let accepted = false;
    let failure: { code?: string | undefined } | undefined;
    try {
      const call = this.client(deadline.signal).interactions.create(
        {
          model: request.model,
          system_instruction: request.system,
          input: [{ type: 'user_input', content: request.parts.map(inputContent) }],
          generation_config: {
            max_output_tokens: request.maxOutputTokens,
            thinking_level: request.effort,
            thinking_summaries: 'auto',
          },
          ...(search ? { tools: [{ type: 'google_search' as const }] } : {}),
          ...(request.jsonSchema
            ? { response_format: { type: 'text' as const, mime_type: 'application/json' as const, schema: request.jsonSchema } }
            : {}),
          // The room keeps its own history; Google does not need to.
          store: false,
          stream: true,
          // Continuations would be billed separately and unseen.
          automatic_continuation: false,
        },
        { maxRetries, timeout: request.timeoutMs + 5_000 },
      );
      const stream = await unlessAborted(call, deadline.signal);
      accepted = true;
      for await (const event of stream) {
        if (event.event_type === 'error') {
          failure = event.error ?? {};
          break;
        }
        received.take(event);
      }
    } catch (error) {
      const cause = deadline.cause();
      if (!accepted && !cause) throw toProviderError('gemini', error);
      const { usage, estimated } = received.usage();
      throw toProviderError('gemini', error, { cause, usage: [usage], estimated });
    }

    const { usage, estimated } = received.usage();
    const fail = (code: Parameters<typeof providerSafeError>[1], explanation?: string) =>
      new ProviderError(providerSafeError('gemini', code, explanation), [usage], estimated);
    const cause = deadline.cause();
    if (!received.final && cause) throw fail(cause);
    if (failure) throw fail(streamErrorCode(failure.code ?? ''));
    if (!received.final) throw fail('NETWORK');

    const { status } = received.final;
    if (status === 'failed' || status === 'cancelled') throw fail('PROVIDER_ERROR');
    if (!received.text.trim()) {
      throw status === 'completed'
        ? fail('EMPTY_RESPONSE')
        : fail('EMPTY_RESPONSE', 'Gemini menghabiskan jatah token untuk berpikir. Naikkan maksimal token Gemini di Pengaturan.');
    }
    return {
      text: received.text,
      model: request.model,
      usage: [usage],
      finish: status === 'completed' ? 'complete' : 'truncated',
      sources: [...received.sources.values()],
      searchQueries: received.queries,
      ...(received.suggestions ? { searchSuggestions: received.suggestions } : {}),
      notices: [],
    };
  }

  async check(model: string): Promise<void> {
    try {
      await this.client(AbortSignal.timeout(CHECK_TIMEOUT_MS)).models.get({ model });
    } catch (error) {
      throw toProviderError('gemini', error);
    }
  }
}
