'use client';

import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** Shorter texts are always shown whole. */
export const FOLD_CHARS = 700;

/** Shows the beginning of a long text, so the final answer is not buried under both analyses. */
export function Foldable({ folded, onToggle, children }: { folded: boolean; onToggle: (() => void) | null; children: ReactNode }) {
  return (
    <>
      <div className={folded ? 'max-h-44 overflow-hidden mask-b-from-50%' : ''} inert={folded}>
        {children}
      </div>
      {onToggle && (
        <button
          type="button"
          aria-expanded={!folded}
          onClick={onToggle}
          className="flex min-h-11 items-center gap-1.5 self-start rounded-lg text-sm font-semibold text-muted hover:text-text"
        >
          <ChevronDown size={16} className={folded ? '' : 'rotate-180'} aria-hidden />
          {folded ? 'Tampilkan semua' : 'Ringkas'}
        </button>
      )}
    </>
  );
}
