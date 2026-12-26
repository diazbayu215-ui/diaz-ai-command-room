import { z } from 'zod';
import { apiRoute, jsonResponse } from '@/lib/server/http';

const amount = z.coerce.number().nonnegative().max(1e9).optional().catch(undefined);
const viewSchema = z.object({
  dailyUsd: amount,
  monthlyUsd: amount,
  day: z.string().max(10).catch(''),
  dayUsd: amount,
  month: z.string().max(7).catch(''),
  monthUsd: amount,
});

/** What was spent, seen with the personal limits and the memory of this browser. */
export const GET = apiRoute(async (request, { ledger }) => {
  const view = viewSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  return jsonResponse(
    await ledger.report({
      limits: { dailyUsd: view.dailyUsd, monthlyUsd: view.monthlyUsd },
      known: { day: view.day, dayUsd: view.dayUsd ?? 0, month: view.month, monthUsd: view.monthUsd ?? 0 },
    }),
  );
});
