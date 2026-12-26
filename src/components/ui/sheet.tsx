'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './button';

const SIDES = {
  /** From the bottom on phones, centred on larger screens. */
  bottom:
    'mt-auto w-full max-w-none rounded-t-2xl sm:m-auto sm:max-w-lg sm:rounded-2xl animate-rise max-h-[88dvh] pb-[env(safe-area-inset-bottom)]',
  left: 'mr-auto h-dvh max-h-none w-[min(20rem,86vw)] rounded-r-2xl animate-slide-left pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]',
  right:
    'ml-auto h-dvh max-h-none w-full max-w-none sm:max-w-lg sm:rounded-l-2xl animate-slide-right pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]',
} as const;

/**
 * A native modal dialog: it keeps the focus inside, closes with Escape and with the back gesture of
 * Android. Render it only while it is open.
 */
export function Sheet({
  title,
  side = 'bottom',
  onClose,
  children,
  footer,
}: {
  title: string;
  side?: keyof typeof SIDES;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // Reading starts at the title. Without this the browser would pick the close button.
    heading.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onClose={onClose}
      onClick={(event) => {
        // Only the area around the content belongs to the dialog element itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className={`border border-line bg-surface p-0 text-text open:flex ${SIDES[side]}`}
    >
      <div className="flex min-h-0 w-full flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 py-2 pl-5 pr-2">
          <h2 ref={heading} id={headingId} tabIndex={-1} className="text-base font-semibold outline-none">
            {title}
          </h2>
          <IconButton label="Tutup" onClick={() => dialog.current?.close()}>
            <X size={20} aria-hidden />
          </IconButton>
        </header>
        {/* "relative" keeps visually hidden inputs in here; placed against the dialog, they would make it scroll its title away. */}
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
        {footer && <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-line p-4 sm:flex-row sm:justify-end">{footer}</footer>}
      </div>
    </dialog>
  );
}
