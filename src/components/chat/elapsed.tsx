'use client';

import { useSyncExternalStore } from 'react';
import { formatClock } from '@/lib/format';

const everySecond = (notify: () => void) => {
  const timer = setInterval(notify, 1_000);
  return () => clearInterval(timer);
};
const seconds = () => Math.floor(Date.now() / 1_000);

/** How long a step has been running. */
export function Elapsed({ since }: { since: string }) {
  const now = useSyncExternalStore(everySecond, seconds, seconds);
  return <span className="tabular-nums">{formatClock(now - Date.parse(since) / 1_000)}</span>;
}
