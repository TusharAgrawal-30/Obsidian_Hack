// How the people who hire workers behave, as told by the workers. Workers almost never get this.
export const LATE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
export const FLAG_UNPAID = 2;
export const FLAG_POOR_STREAK = 3;

// paid: what the customer said at the end of the job. paidAt: when the worker marked the money received.
export type PayerEvent = { at: number; paid: 'now' | 'later'; paidAt: number | null; workerSays: 'good' | 'poor' | null };

export type PayerScore = {
  jobs: number;
  paidOnTime: number;
  unpaidLate: number;
  poorReports: number;
  flagged: boolean;
};

export function payerScore(events: PayerEvent[], now: number): PayerScore {
  const late = (e: PayerEvent) => (e.paidAt ?? now) - e.at > LATE_AFTER_MS;
  const unpaidLate = events.filter((e) => e.paid === 'later' && e.paidAt === null && late(e)).length;
  const paidOnTime = events.filter((e) => e.paid === 'now' || (e.paidAt !== null && !late(e))).length;
  const reports = events.filter((e) => e.workerSays !== null);
  const lastGood = reports.findLastIndex((e) => e.workerSays === 'good');
  const poorStreak = reports.length - lastGood - 1;
  return {
    jobs: events.length,
    paidOnTime,
    unpaidLate,
    poorReports: reports.filter((e) => e.workerSays === 'poor').length,
    // A flag warns the next worker. It never stops the customer from booking.
    flagged: unpaidLate >= FLAG_UNPAID || poorStreak >= FLAG_POOR_STREAK,
  };
}
