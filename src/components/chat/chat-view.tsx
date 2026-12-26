'use client';

import { ArrowDown, Ellipsis } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRoomState } from '@/components/room-context';
import { Button, IconButton } from '@/components/ui/button';
import { FollowScroll } from '@/lib/client/follow-scroll';
import type { Thread } from '@/types/chat';
import { EmptyRoom } from './empty-room';
import { TurnView } from './turn-view';

/** Older turns are drawn only on request; a phone feels the difference. */
const PAGE = 15;

/** The newest final answer, or the newest command while there is none. */
function newestTop(view: HTMLElement): number | null {
  const newest = [...view.querySelectorAll('[data-anchor]')].at(-1);
  return newest ? newest.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop : null;
}

function useFollowScroll() {
  const view = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [follow] = useState(() => new FollowScroll());
  const state = useSyncExternalStore(follow.subscribe, follow.getState, follow.getState);

  useEffect(() => {
    const element = view.current;
    if (!element || !content.current) return;
    follow.attach({ view: element, newestTop: () => newestTop(element) });
    const observer = new ResizeObserver(follow.align);
    // The view itself gets smaller when the keyboard of a phone opens.
    observer.observe(element);
    observer.observe(content.current);
    return () => {
      observer.disconnect();
      follow.attach(null);
    };
  }, [follow]);

  return { view, content, follow, ...state };
}

function Conversation({ thread, onMenu, onExample }: { thread: Thread | undefined; onMenu: (id: string) => void; onExample: (text: string) => void }) {
  const turns = useRoomState((state) => state.turns);
  const [shown, setShown] = useState(PAGE);
  const { view, content, follow, following, farFromEnd } = useFollowScroll();

  // A new command is what Diaz wants to see now, wherever the view was before.
  const newest = turns.at(-1)?.id;
  useEffect(() => follow.toStart(), [follow, newest]);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={view}
        onScroll={() => follow.onScroll()}
        onWheel={(event) => follow.onWheel(event.deltaY)}
        onTouchMove={() => follow.onTouchMove()}
        onKeyDown={(event) => follow.onKey(event.key)}
        // The scrollbar belongs to the element itself.
        onPointerDown={(event) => event.target === event.currentTarget && follow.onTouchMove()}
        onClickCapture={(event) => event.target instanceof Element && event.target.closest('[aria-expanded], summary') && follow.onOpened()}
        className="h-full overflow-y-auto overscroll-contain"
      >
        <div ref={content} className="mx-auto min-h-full max-w-4xl px-3 pb-4 pt-3 sm:px-6">
          {thread && (
            <div className="flex items-center gap-1 pb-3">
              <h2 className="min-w-0 truncate pl-1 text-sm text-muted">{thread.title}</h2>
              <IconButton label="Menu percakapan" onClick={() => onMenu(thread.id)}>
                <Ellipsis size={18} aria-hidden />
              </IconButton>
            </div>
          )}
          {!thread && turns.length === 0 && <EmptyRoom onExample={onExample} />}
          {turns.length > shown && (
            <Button variant="quiet" className="mb-4 w-full" onClick={() => setShown(shown + PAGE)}>
              Tampilkan yang lebih lama ({turns.length - shown})
            </Button>
          )}
          <div className="space-y-10">
            {turns.slice(-shown).map((turn) => (
              <TurnView key={turn.id} turn={turn} following={following} />
            ))}
          </div>
        </div>
      </div>
      {farFromEnd && (
        <IconButton
          label="Ke pesan terakhir"
          onClick={() => follow.toEnd()}
          className="absolute bottom-3 right-4 rounded-full border border-line bg-raised text-text shadow-lg shadow-black/20"
        >
          <ArrowDown size={19} aria-hidden />
        </IconButton>
      )}
    </div>
  );
}

export function ChatView({ onMenu, onExample }: { onMenu: (id: string) => void; onExample: (text: string) => void }) {
  const threadId = useRoomState((state) => state.threadId);
  const thread = useRoomState((state) => state.threads.find((item) => item.id === state.threadId));
  return <Conversation key={threadId ?? 'new'} thread={thread} onMenu={onMenu} onExample={onExample} />;
}
