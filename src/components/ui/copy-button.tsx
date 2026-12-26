'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { copyText } from '@/lib/client/clipboard';
import { IconButton } from './button';

export function CopyButton({ text, label, className }: { text: string | (() => string); label: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2_000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => setState((await copyText(typeof text === 'function' ? text() : text)) ? 'copied' : 'failed');

  return (
    <>
      <IconButton label={label} className={className} onClick={() => void copy()}>
        {state === 'copied' ? <Check size={17} className="text-ok" aria-hidden /> : <Copy size={17} aria-hidden />}
      </IconButton>
      <span role="status" className="sr-only">
        {state === 'copied' ? 'Tersalin' : state === 'failed' ? 'Gagal menyalin' : ''}
      </span>
    </>
  );
}
