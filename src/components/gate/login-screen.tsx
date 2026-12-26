'use client';

import { useRouter } from 'next/navigation';
import { roomApi } from '@/lib/client/api';
import { GateFrame } from './gate-frame';
import { SignInForm } from './sign-in-form';

export function LoginScreen() {
  const router = useRouter();
  return (
    <GateFrame>
      <SignInForm
        onSubmit={async (passcode) => {
          await roomApi.signIn(passcode);
          router.refresh();
        }}
      />
      <p className="text-sm text-muted">Kode akses adalah nilai APP_PASSCODE yang diisi saat aplikasi ini dipasang.</p>
    </GateFrame>
  );
}
