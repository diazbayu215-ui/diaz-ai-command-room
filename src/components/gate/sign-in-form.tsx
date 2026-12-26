'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ApiFailure, OFFLINE } from '@/lib/client/api';

/** Asks for the passcode. It is sent once and never stored; the server answers with a session cookie. */
export function SignInForm({ onSubmit }: { onSubmit: (passcode: string) => Promise<void> }) {
  const [passcode, setPasscode] = useState('');
  const [visible, setVisible] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !passcode) return;
    setBusy(true);
    setProblem(null);
    try {
      await onSubmit(passcode);
      setPasscode('');
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.safe.message : OFFLINE.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold">
        Kode akses
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            id={id}
            type={visible ? 'text' : 'password'}
            name="passcode"
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={passcode}
            onChange={(event) => setPasscode(event.target.value)}
            aria-invalid={problem !== null}
            aria-describedby={problem ? `${id}-problem` : undefined}
            className="h-11 w-full rounded-xl border border-edge bg-bg pr-11 pl-3 text-base aria-invalid:border-bad"
          />
          <button
            type="button"
            aria-label={visible ? 'Sembunyikan kode' : 'Lihat kode'}
            // The field keeps the focus, so the keyboard of the phone stays open.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setVisible(!visible)}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-xl text-muted hover:text-text"
          >
            {visible ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
          </button>
        </div>
        <Button type="submit" variant="primary" disabled={busy || !passcode}>
          {busy ? 'Memeriksa' : 'Masuk'}
        </Button>
      </div>
      {problem && (
        <p id={`${id}-problem`} role="alert" className="text-sm text-bad">
          {problem}
        </p>
      )}
    </form>
  );
}
