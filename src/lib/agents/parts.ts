import 'server-only';
import { attachmentTokens, estimateTokens } from '@/lib/usage/estimate';
import type { ProviderRequest } from './provider';

/** Text files travel inside the prompt, clearly marked as material rather than instructions. */
export function textAttachment(name: string, text: string): string {
  return `<lampiran nama="${name}">\n${text}\n</lampiran>`;
}

/** What the request itself costs when the provider never reported it. */
export function estimatePrompt(request: ProviderRequest): number {
  return request.parts.reduce(
    (sum, part) => sum + (part.type === 'text' ? estimateTokens(part.text) : attachmentTokens(part.attachment)),
    estimateTokens(request.system),
  );
}
