'use client';

import { useState } from 'react';

export const MENTIONS = [
  { name: 'claude', does: 'Hanya Claude' },
  { name: 'gemini', does: 'Hanya Gemini' },
  { name: 'team', does: 'Keduanya, lalu disatukan' },
  { name: 'deep', does: 'Dengan kritik dan revisi, paling mahal' },
] as const;

export type Mention = (typeof MENTIONS)[number];

const UNFINISHED = /(?:^|[\s(])@(\w*)$/;

/** Suggestions while a mention is being typed right before the cursor. */
export function useMentions(text: string, cursor: number) {
  const [choice, setChoice] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const before = text.slice(0, cursor);
  const typed = UNFINISHED.exec(before)?.[1]?.toLowerCase();
  const matches = typed === undefined || dismissed === before ? [] : MENTIONS.filter(({ name }) => name.startsWith(typed) && name !== typed);
  const selected = matches.length > 0 ? choice % matches.length : 0;

  return {
    matches,
    selected,
    move: (steps: number) => setChoice((selected + steps + matches.length) % matches.length),
    dismiss: () => setDismissed(before),
    /** The text with the mention completed, and where the cursor belongs afterwards. */
    complete: (mention: Mention) => {
      const start = before.length - (typed?.length ?? 0);
      const completed = `${text.slice(0, start)}${mention.name} `;
      return { text: completed + text.slice(cursor).replace(/^ /, ''), cursor: completed.length };
    },
  };
}
