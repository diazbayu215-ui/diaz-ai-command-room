'use client';

import { Button } from '@/components/ui/button';

/** Shown when drawing the page itself went wrong. The conversations are safe in the browser. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="max-w-sm space-y-4">
        <h1 className="text-xl font-semibold">Tampilan gagal dimuat</h1>
        <p className="text-body text-muted">Percakapan Anda tetap tersimpan di browser ini. Muat ulang untuk melanjutkan.</p>
        <Button variant="primary" onClick={reset}>
          Muat ulang
        </Button>
      </div>
    </main>
  );
}
