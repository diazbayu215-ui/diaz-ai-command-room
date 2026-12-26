'use client';

import { memo } from 'react';
import { useModelLabel } from '@/components/room-context';
import { CopyButton } from '@/components/ui/copy-button';
import { RoomMark } from '@/components/ui/glyphs';
import { lookOf } from '@/lib/client/turn-view';
import { formatWhen } from '@/lib/format';
import type { StepView } from '@/types/chat';
import type { Dissent } from '@/types/run';
import { Elapsed } from './elapsed';
import { Markdown } from './markdown';
import { DemoTag } from './step-message';

function originOf(view: StepView): string {
  if (view.status !== 'failed') return 'Disusun Claude dari analisis Claude dan Gemini';
  return `${lookOf(view) === 'stopped' ? 'Dihentikan' : 'Terputus'} saat Claude menyusunnya`;
}

/** The result Diaz asked for. It exists only when both agents delivered, so it may say so. */
export const FinalAnswer = memo(function FinalAnswer({ view, demo }: { view: StepView; demo: boolean }) {
  const labelOf = useModelLabel();
  const { result } = view;
  const text = result?.text ?? view.text;
  const brokenOff = view.status === 'failed';
  // The notice below the messages already says that the step failed.
  if (brokenOff && !text) return null;
  const title = brokenOff ? 'Jawaban akhir, belum selesai' : 'Jawaban akhir';
  return (
    <section role="group" aria-label={title} data-anchor className="relative overflow-hidden rounded-2xl border border-line bg-raised">
      <span className="absolute inset-x-0 top-0 flex h-[3px]" aria-hidden>
        <span className="flex-1 bg-claude" />
        <span className="flex-1 bg-gemini" />
      </span>
      <div className="space-y-3 px-4 pb-4 pt-4 sm:px-6 sm:pb-6 sm:pt-5">
        <header className="flex items-start gap-3">
          <RoomMark size={30} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="flex flex-wrap items-center gap-x-2 text-lg font-bold leading-tight">
              {title} {demo && <DemoTag />}
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              {demo ? 'Contoh bentuk jawaban, tidak ada AI yang dipanggil' : `${originOf(view)} · ${labelOf(view.model)}`} ·{' '}
              <time dateTime={view.startedAt}>{formatWhen(view.startedAt)}</time>
            </p>
          </div>
          {result && <CopyButton text={result.text} label="Salin jawaban akhir" className="-mr-1.5 -mt-1" />}
        </header>
        {view.status === 'running' && (
          <p className="text-sm text-muted">
            <span className="font-semibold">Menyusun jawaban akhir</span> <Elapsed since={view.startedAt} />
            {view.detail && <span className="block wrap-anywhere">{view.detail}</span>}
          </p>
        )}
        {text && (
          <div className="text-base leading-relaxed">
            <Markdown text={text} growing={view.status === 'running'} />
          </div>
        )}
        {result?.finish === 'truncated' && (
          <p className="text-sm text-warn">Teks ini terpotong oleh batas token. Naikkan batasnya di Pengaturan, tab Model.</p>
        )}
        {result?.notices.map((notice) => (
          <p key={notice} className="text-sm text-muted">
            {notice}
          </p>
        ))}
      </div>
    </section>
  );
});

/** Where the agents still disagree after the work. `undefined` means the list could not be read. */
export function DissentList({ items, deep, demo }: { items: readonly Dissent[] | undefined; deep: boolean; demo: boolean }) {
  if (!items) {
    return <p className="px-1 text-sm text-muted">Daftar perbedaan pendapat tidak terbaca. Periksa isi jawaban akhir.</p>;
  }
  if (items.length === 0) {
    return deep ? <p className="px-1 text-sm text-muted">Claude mencatat tidak ada perbedaan pendapat yang tersisa.</p> : null;
  }
  return (
    <section role="group" aria-label="Perbedaan pendapat yang belum selesai" className="space-y-4 rounded-2xl border border-line px-4 py-4 sm:px-6">
      <h3 className="flex flex-wrap items-center gap-x-2 font-semibold">Perbedaan pendapat yang belum selesai {demo && <DemoTag />}</h3>
      {items.map((item, index) => (
        <div key={index} className="space-y-2 text-body not-first-of-type:border-t not-first-of-type:border-line not-first-of-type:pt-4">
          <p className="font-semibold">{item.topic}</p>
          <dl className="grid gap-2 sm:grid-cols-2 sm:gap-5">
            <div className="border-l-[3px] border-claude pl-3">
              <dt className="text-sm text-muted">Claude</dt>
              <dd>{item.claude}</dd>
            </div>
            <div className="border-l-[3px] border-gemini pl-3">
              <dt className="text-sm text-muted">Gemini</dt>
              <dd>{item.gemini}</dd>
            </div>
          </dl>
          <p>
            <span className="text-muted">Yang perlu diputuskan: </span>
            <span>{item.consequence}</span>
          </p>
        </div>
      ))}
    </section>
  );
}
