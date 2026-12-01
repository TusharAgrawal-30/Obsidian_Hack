import type { ReceiptPayload } from './receipt.ts';

// A signed summary of what a worker earned through confirmed jobs: proof of income for a loan or a room.
export const REPORT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PERIODS = [3, 6, 12] as const;

export type KamaiPayload = {
  v: 1;
  id: string;
  worker: { id: string; name: string };
  from: string;
  to: string;
  jobs: number;
  total: number;
  onSiteShare: number;
  months: { month: string; jobs: number; total: number }[];
  trades: Record<string, number>;
  issuedAt: string;
  expiresAt: string;
};

const monthOf = (iso: string) => iso.slice(0, 7);

// Only money the customer said was paid, or the worker later marked received, counts as earned.
export function summarise(receipts: { payload: ReceiptPayload; received: boolean }[], from: number, to: number) {
  const inRange = receipts.filter((r) => {
    const t = Date.parse(r.payload.issuedAt);
    return t >= from && t <= to && (r.payload.payment === 'now' || r.received);
  });
  const months = new Map<string, { jobs: number; total: number }>();
  const trades: Record<string, number> = {};
  for (const { payload } of inRange) {
    const m = months.get(monthOf(payload.issuedAt)) ?? { jobs: 0, total: 0 };
    months.set(monthOf(payload.issuedAt), { jobs: m.jobs + 1, total: m.total + payload.amount });
    trades[payload.trade] = (trades[payload.trade] ?? 0) + 1;
  }
  const onSite = inRange.filter((r) => r.payload.witness === 'on_site').length;
  return {
    jobs: inRange.length,
    total: inRange.reduce((s, r) => s + r.payload.amount, 0),
    onSiteShare: inRange.length ? Math.round((onSite / inRange.length) * 100) / 100 : 0,
    months: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, ...v })),
    trades,
  };
}

export function monthsBack(now: number, months: number): number {
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d.getTime();
}
