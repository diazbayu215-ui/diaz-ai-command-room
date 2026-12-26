'use client';

import { Download, Trash2, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useRoom, useRoomState } from '@/components/room-context';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { LIMITS } from '@/config/app';
import { downloadFile } from '@/lib/client/download';
import type { ExportFormat } from '@/lib/storage/export';
import type { Thread } from '@/types/chat';

const INPUT = 'h-11 w-full min-w-0 rounded-xl border border-edge bg-bg px-3 text-base placeholder:text-faint';

/** Session memory: facts that travel with every command of this conversation. */
function Notes({ thread }: { thread: Thread }) {
  const { store } = useRoom();
  const [text, setText] = useState('');
  const id = useId();
  const full = thread.notes.length >= LIMITS.notes;

  const add = (event: FormEvent) => {
    event.preventDefault();
    const note = text.trim();
    if (!note || full) return;
    void store.updateThread(thread.id, { notes: [...thread.notes, note] });
    setText('');
  };

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Catatan percakapan</h3>
      <p className="text-sm text-muted">Fakta yang selalu ikut dikirim ke kedua agent di percakapan ini, misalnya nomor lini atau target.</p>
      {thread.notes.length > 0 && (
        <ul className="space-y-1">
          {thread.notes.map((note, index) => (
            <li key={index} className="flex items-center rounded-xl bg-raised pl-3 text-sm">
              <span className="min-w-0 flex-1 py-2 wrap-anywhere">{note}</span>
              <button
                type="button"
                aria-label={`Hapus catatan ${note}`}
                onClick={() => void store.updateThread(thread.id, { notes: thread.notes.filter((_, place) => place !== index) })}
                className="grid size-11 shrink-0 place-items-center text-muted hover:text-text"
              >
                <X size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="text-sm text-muted">Maksimal {LIMITS.notes} catatan. Hapus satu untuk menambah yang baru.</p>
      ) : (
        <form onSubmit={add} className="flex gap-2">
          <label htmlFor={id} className="sr-only">
            Catatan baru
          </label>
          <input id={id} value={text} maxLength={LIMITS.noteChars} onChange={(event) => setText(event.target.value)} placeholder="Tambah catatan" className={INPUT} />
          <Button type="submit" disabled={!text.trim()}>
            Tambah
          </Button>
        </form>
      )}
    </section>
  );
}

function Contents({ thread, onDeleted }: { thread: Thread; onDeleted: () => void }) {
  const { store } = useRoom();
  const [title, setTitle] = useState(thread.title);
  const [asking, setAsking] = useState(false);
  const id = useId();

  const rename = (next: string) => {
    setTitle(next);
    if (next.trim()) void store.updateThread(thread.id, { title: next.trim() });
  };
  const save = async (format: ExportFormat) => {
    const file = await store.exportThread(thread.id, format);
    if (file) downloadFile(file);
  };

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-sm font-semibold">
          Judul
        </label>
        <input id={id} value={title} maxLength={120} onChange={(event) => rename(event.target.value)} className={INPUT} />
      </div>
      <Notes thread={thread} />
      {thread.summary && (
        <details className="text-sm">
          <summary className="flex min-h-11 items-center font-semibold">Ringkasan yang diingat agent</summary>
          <p className="whitespace-pre-wrap text-muted wrap-anywhere">{thread.summary.text}</p>
        </details>
      )}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Simpan salinan</h3>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save('markdown')}>
            <Download size={16} aria-hidden />
            Ekspor Markdown
          </Button>
          <Button onClick={() => void save('json')}>
            <Download size={16} aria-hidden />
            Ekspor JSON
          </Button>
        </div>
      </section>
      <section className="space-y-3 border-t border-line pt-5">
        {asking ? (
          <>
            <p className="text-sm">Semua pesan dan lampirannya dihapus dari browser ini dan tidak bisa dikembalikan.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                onClick={() => {
                  onDeleted();
                  void store.deleteThread(thread.id);
                }}
              >
                Ya, hapus permanen
              </Button>
              <Button onClick={() => setAsking(false)}>Batal</Button>
            </div>
          </>
        ) : (
          <Button variant="quiet" onClick={() => setAsking(true)} className="-ml-4 text-bad hover:text-bad">
            <Trash2 size={16} aria-hidden />
            Hapus percakapan
          </Button>
        )}
      </section>
    </div>
  );
}

export function ThreadSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const thread = useRoomState((state) => state.threads.find((item) => item.id === id));
  if (!thread) return null;
  return (
    <Sheet title="Percakapan" onClose={onClose}>
      <Contents thread={thread} onDeleted={onClose} />
    </Sheet>
  );
}
