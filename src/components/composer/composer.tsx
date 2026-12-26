'use client';

import { ArrowUp, ChevronDown, Paperclip, Square } from 'lucide-react';
import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { useBusyTurn, useRoom, useRoomState } from '@/components/room-context';
import { IconButton } from '@/components/ui/button';
import { LIMITS } from '@/config/app';
import { MEMBERS, MODES } from '@/config/members';
import { ACCEPTED_FILES, addFiles, FileRejected, readFile } from '@/lib/client/attachments';
import { resolveRoute } from '@/lib/orchestrator/router';
import type { DraftFile } from '@/types/chat';
import { FileChips } from './file-chips';
import { ModeSheet } from './mode-sheet';
import { useMentions, type Mention } from './use-mentions';

const DRAFT_DELAY_MS = 400;

export interface ComposerHandle {
  /** Puts a text into the box, ready to be changed. */
  fill: (text: string) => void;
}

/** The one place where Diaz gives commands. */
export function Composer({ ref }: { ref?: Ref<ComposerHandle> }) {
  const { store, config } = useRoom();
  const settings = useRoomState((state) => state.settings);
  const askingPrice = useRoomState((state) => state.askingPrice);
  const stopping = useRoomState((state) => Object.values(state.connections).includes('stopping'));
  const busyTurn = useBusyTurn();
  const [text, setText] = useState(settings.draft);
  const [cursor, setCursor] = useState(text.length);
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [choosingMode, setChoosingMode] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const listId = useId();

  const route = resolveRoute({ text, mode: settings.mode, agent: settings.agent, available: config.configured });
  const mentions = useMentions(text, cursor);
  const tooLong = text.length > LIMITS.commandChars;
  const canSend = route.command !== '' && !sending && !tooLong;

  // A phone may drop the app at any moment, so the text is kept while it is being written.
  useEffect(() => {
    if (text === store.getState().settings.draft) return;
    const timer = setTimeout(() => void store.updateSettings({ draft: text }), DRAFT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, store]);

  const write = (next: string, at: number) => {
    setText(next);
    setCursor(at);
  };

  /** The cursor can only be placed once the new text is there, and has to be there before the next key. */
  const replace = (next: string, at: number) => {
    flushSync(() => write(next, at));
    box.current?.focus();
    box.current?.setSelectionRange(at, at);
  };

  const complete = (mention: Mention) => {
    const completed = mentions.complete(mention);
    replace(completed.text, completed.cursor);
  };

  useImperativeHandle(ref, () => ({ fill: (next) => replace(next, next.length) }));

  const send = async () => {
    if (!canSend || busyTurn) return;
    setSending(true);
    setProblems([]);
    // Leaves the keyboard closed on a phone, so the answer has the whole screen.
    if (matchMedia('(pointer: coarse)').matches) box.current?.blur();
    const sent = await store.send(text, files);
    setSending(false);
    if (!sent) return;
    write('', 0);
    setFiles([]);
    void store.updateSettings({ draft: '' });
  };

  const attach = async (chosen: Iterable<File>) => {
    const results = await Promise.allSettled([...chosen].map(readFile));
    const read = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    const rejected = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason instanceof FileRejected ? result.reason.message : 'Satu file gagal dibaca.'] : [],
    );
    const added = addFiles(files, read, config.limits);
    setFiles(added.files);
    setProblems([...rejected, ...added.problems]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also confirms a word in the keyboards of some languages.
    if (event.nativeEvent.isComposing) return;
    if (mentions.matches.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        return mentions.move(event.key === 'ArrowDown' ? 1 : -1);
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        return complete(mentions.matches[mentions.selected]!);
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        return mentions.dismiss();
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !matchMedia('(pointer: coarse)').matches) {
      event.preventDefault();
      void send();
    }
  };

  const oneAgent = route.mode === 'single' || route.mode === 'quick' ? route.agent : null;

  return (
    <div className="mx-auto w-full max-w-4xl px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 sm:px-6">
      {problems.length > 0 && (
        <ul role="alert" className="space-y-1 px-1 pb-2 text-sm text-bad">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <div
        className="relative rounded-2xl border border-edge bg-surface focus-within:border-muted"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void attach(event.dataTransfer.files);
        }}
      >
        {mentions.matches.length > 0 && (
          <ul id={listId} role="listbox" aria-label="Pilih penerima" className="absolute inset-x-0 bottom-full z-10 mb-2 overflow-hidden rounded-2xl border border-line bg-raised p-1">
            {mentions.matches.map((mention, index) => (
              <li
                key={mention.name}
                id={`${listId}-${mention.name}`}
                role="option"
                aria-selected={index === mentions.selected}
                // Pressing must not take the focus, or the phone keyboard would close and open again.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => complete(mention)}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 aria-selected:bg-line"
              >
                <span className="w-20 font-semibold">@{mention.name}</span>
                <span className="text-sm text-muted">{mention.does}</span>
              </li>
            ))}
          </ul>
        )}
        <FileChips files={files} onRemove={(id) => setFiles(files.filter((file) => file.id !== id))} />
        <textarea
          ref={box}
          aria-label="Perintah untuk tim"
          aria-autocomplete="list"
          aria-controls={mentions.matches.length > 0 ? listId : undefined}
          aria-activedescendant={mentions.matches.length > 0 ? `${listId}-${mentions.matches[mentions.selected]!.name}` : undefined}
          placeholder="Tulis perintah, atau @ untuk memilih agent"
          rows={1}
          value={text}
          onChange={(event) => write(event.target.value, event.target.selectionStart)}
          onSelect={(event) => setCursor(event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            if (event.clipboardData.files.length === 0) return;
            event.preventDefault();
            void attach(event.clipboardData.files);
          }}
          className="block field-sizing-content max-h-[38dvh] min-h-12 w-full resize-none bg-transparent px-4 pb-1 pt-3 text-base placeholder:text-faint focus-visible:outline-none"
        />
        <div className="flex items-center gap-1 px-1.5 pb-1.5">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept={ACCEPTED_FILES}
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])];
              // Lets Diaz choose the same file again after removing it.
              event.target.value = '';
              void attach(chosen);
            }}
          />
          <IconButton label="Lampirkan gambar, PDF, atau teks" onClick={() => picker.current?.click()}>
            <Paperclip size={19} aria-hidden />
          </IconButton>
          <button
            type="button"
            aria-label={`Mode ${MODES[route.mode].label}. Ganti mode`}
            onClick={() => setChoosingMode(true)}
            className="flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold hover:bg-raised"
          >
            {MODES[route.mode].label}
            {oneAgent && oneAgent !== 'auto' && <span className="font-normal text-muted">{MEMBERS[oneAgent].name}</span>}
            <ChevronDown size={15} className="text-muted" aria-hidden />
          </button>
          <span className="min-w-0 flex-1 truncate px-1 text-right text-sm text-bad" role={tooLong ? 'alert' : undefined}>
            {tooLong && `Terlalu panjang, maksimal ${LIMITS.commandChars.toLocaleString('id-ID')} karakter`}
          </span>
          {busyTurn ? (
            <IconButton
              label="Hentikan"
              disabled={stopping}
              onClick={() => void store.stop(busyTurn)}
              className="border border-edge text-text"
            >
              <Square size={15} fill="currentColor" aria-hidden />
            </IconButton>
          ) : (
            <IconButton
              label="Kirim"
              disabled={!canSend}
              aria-busy={sending || askingPrice}
              onClick={() => void send()}
              className="bg-final text-on-final hover:bg-final hover:text-on-final hover:opacity-90"
            >
              <ArrowUp size={20} strokeWidth={2.4} aria-hidden />
            </IconButton>
          )}
        </div>
      </div>
      {choosingMode && <ModeSheet onClose={() => setChoosingMode(false)} />}
    </div>
  );
}
