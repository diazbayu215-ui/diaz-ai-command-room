'use client';

import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ApiFailure, OFFLINE } from '@/lib/client/api';

/** Asks for the passcode. It is sent once and never stored; the server answers with a session cookie. */
export function SignInForm({ onSubmit }: { onSubmit: (passcode: string) => Promise<void> }) {
  const [passcode, setPasscode] = useState('');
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
        <input
          id={id}
          type="password"
          name="passcode"
          autoComplete="current-password"
          required
          value={passcode}
          onChange={(event) => setPasscode(event.target.value)}
          aria-invalid={problem !== null}
          aria-describedby={problem ? `${id}-problem` : undefined}
          className="h-11 min-w-0 flex-1 rounded-xl border border-edge bg-bg px-3 text-base aria-invalid:border-bad"
        />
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
