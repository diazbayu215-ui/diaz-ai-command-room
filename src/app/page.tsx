import { headers } from 'next/headers';
import { connection } from 'next/server';
import { CommandRoom } from '@/components/command-room';
import { LoginScreen } from '@/components/gate/login-screen';
import { SetupScreen } from '@/components/gate/setup-screen';
import { ConfigError } from '@/config/env';
import { hasSession } from '@/lib/server/http';
import { publicConfig } from '@/lib/server/public-config';
import { getRuntime, type Runtime } from '@/lib/server/runtime';

function openRuntime(): Runtime | ConfigError {
  try {
    return getRuntime();
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
}

/** Decides on the server who gets to see the room. The API routes check the same things again. */
export default async function Page() {
  await connection();
  const runtime = openRuntime();
  if (runtime instanceof ConfigError) return <SetupScreen problem={runtime.message} />;
  if (runtime.policy === 'unconfigured') return <SetupScreen />;
  if (!hasSession((await headers()).get('cookie'), runtime)) return <LoginScreen />;
  return <CommandRoom config={publicConfig(runtime.config)} />;
}
