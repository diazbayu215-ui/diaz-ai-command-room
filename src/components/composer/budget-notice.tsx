'use client';

import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useRoom, useRoomState } from '@/components/room-context';
import { formatUsd } from '@/lib/format';

const share = (used: number, limit: number) => (limit > 0 ? used / limit : 1);

/** Appears where the next command is written, before it is refused. */
export function BudgetNotice({ onOpen }: { onOpen: () => void }) {
  const { config } = useRoom();
  const usage = useRoomState((state) => state.usage);
  if (config.demo || !usage || usage.level === 'ok') return null;
  const daily = share(usage.dayUsd, usage.dayLimitUsd) >= share(usage.monthUsd, usage.monthLimitUsd);
  const [period, used, limit] = daily ? ['hari ini', usage.dayUsd, usage.dayLimitUsd] : ['bulan ini', usage.monthUsd, usage.monthLimitUsd];
  const over = usage.level === 'exceeded';
  const Icon = over ? CircleAlert : TriangleAlert;
  return (
    <div className="mx-auto w-full max-w-4xl px-3 sm:px-6">
      <button type="button" onClick={onOpen} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 text-left text-sm hover:bg-raised">
        <Icon size={16} className={`shrink-0 ${over ? 'text-bad' : 'text-warn'}`} aria-hidden />
        <span>
          Biaya {period} {formatUsd(used)} dari batas {formatUsd(limit)}.{over && ' Perintah baru ditolak sampai batasnya dinaikkan atau berganti.'}
        </span>
      </button>
    </div>
  );
}
