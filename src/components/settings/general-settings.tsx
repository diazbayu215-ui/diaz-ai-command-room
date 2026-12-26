'use client';

import { LogOut, Smartphone } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useRoom, useRoomState } from '@/components/room-context';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/fields';
import { ApiFailure, OFFLINE } from '@/lib/client/api';
import { installOffer } from '@/lib/client/install';
import { applyTheme, readTheme, type Theme } from '@/lib/theme';

const THEMES: readonly { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Gelap' },
  { value: 'light', label: 'Terang' },
  { value: 'system', label: 'Ikuti HP' },
];

export function GeneralSettings({ onSignedOut }: { onSignedOut: () => void }) {
  const { store, config } = useRoom();
  const storage = useRoomState((state) => state.storage);
  const [theme, setTheme] = useState(() => readTheme(document.documentElement.dataset.theme));
  const [problem, setProblem] = useState<string | null>(null);
  const installable = useSyncExternalStore(installOffer.subscribe, installOffer.available, () => false);

  const signOut = async () => {
    setProblem(null);
    try {
      await store.signOut();
      onSignedOut();
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.safe.message : OFFLINE.message);
    }
  };

  return (
    <div className="space-y-8">
      <Segmented
        label="Tampilan"
        value={theme}
        options={THEMES}
        onChange={(next) => {
          setTheme(next);
          applyTheme(next);
        }}
      />
      {installable && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Layar utama</h3>
          <p className="text-sm text-muted">Pasang sebagai aplikasi supaya terbuka tanpa bilah browser.</p>
          <Button onClick={() => void installOffer.accept()}>
            <Smartphone size={16} aria-hidden />
            Pasang di layar utama
          </Button>
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Penyimpanan</h3>
        <p className="text-sm text-muted">
          {storage === 'ok'
            ? 'Percakapan, lampiran, dan pengaturan tersimpan di browser ini saja. Membersihkan data browser ikut menghapusnya, jadi ekspor yang penting.'
            : 'Browser ini menolak menyimpan data. Percakapan hilang saat tab ditutup, jadi ekspor yang penting sekarang.'}
        </p>
      </section>
      {config.passcode && (
        <section className="space-y-2 border-t border-line pt-6">
          <Button onClick={() => void signOut()}>
            <LogOut size={16} aria-hidden />
            Keluar
          </Button>
          <p className="text-sm text-muted">Percakapan tetap ada di browser ini dan muncul lagi setelah Anda masuk.</p>
          {problem && (
            <p role="alert" className="text-sm text-bad">
              {problem}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
