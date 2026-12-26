import { ExternalLink } from 'lucide-react';
import type { Source } from '@/types/run';

function siteOf(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : '';
}

export function Sources({ sources }: { sources: readonly Source[] }) {
  const safe = sources.filter((source) => /^https?:\/\//i.test(source.url));
  if (safe.length === 0) return null;
  return (
    <details className="group text-sm" open={safe.length <= 3}>
      <summary className="flex min-h-11 items-center gap-1.5 font-semibold text-muted">{safe.length} sumber</summary>
      <ul className="space-y-1">
        {safe.map((source, index) => (
          <li key={index}>
            <a href={source.url} target="_blank" rel="noopener noreferrer" className="flex min-h-9 items-center gap-2 hover:underline">
              <ExternalLink size={14} className="shrink-0 text-faint" aria-hidden />
              <span className="min-w-0 wrap-anywhere">{source.title || siteOf(source.url)}</span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Google asks everyone who shows a grounded answer to show its search suggestions next to it, unchanged.
 * They come as HTML, so they live in a frame that can open links and nothing else.
 */
export function SearchSuggestions({ html }: { html: string }) {
  return (
    <iframe
      title="Saran pencarian Google"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={`<!doctype html><meta name="viewport" content="width=device-width"><base target="_blank"><style>body{margin:0}</style>${html}`}
      className="h-16 w-full rounded-lg border-0"
      loading="lazy"
    />
  );
}
