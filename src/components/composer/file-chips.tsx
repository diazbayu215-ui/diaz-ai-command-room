'use client';

import { FileText, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DraftFile } from '@/types/chat';

function Thumbnail({ blob }: { blob: Blob }) {
  const [url] = useState(() => URL.createObjectURL(blob));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  // eslint-disable-next-line @next/next/no-img-element -- a local file, nothing to optimise
  return <img src={url} alt="" className="size-9 rounded-lg object-cover" />;
}

const sizeOf = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`;

export function FileChips({ files, onRemove }: { files: readonly DraftFile[]; onRemove: (id: string) => void }) {
  if (files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2 px-3 pt-3">
      {files.map((file) => (
        <li key={file.id} className="flex max-w-full items-center gap-2 rounded-xl border border-line bg-raised py-1 pl-1.5">
          {file.kind === 'image' ? <Thumbnail blob={file.blob} /> : <FileText size={18} className="ml-1.5 shrink-0 text-muted" aria-hidden />}
          <span className="min-w-0 text-sm">
            <span className="block max-w-44 truncate">{file.name}</span>
            <span className="block text-xs text-faint">{sizeOf(file.size)}</span>
          </span>
          <button
            type="button"
            aria-label={`Hapus ${file.name}`}
            onClick={() => onRemove(file.id)}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:text-text"
          >
            <X size={16} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}
