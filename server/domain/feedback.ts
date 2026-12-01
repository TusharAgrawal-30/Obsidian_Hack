// Copied from HunarPass (server/domain/feedback.ts) so both apps flag a card by the same rule.
// Job reports from the employer who asked for the test. They sit beside the signed card, never inside it.
export const POOR_STREAK = 3;
export const MAX_REPORTS = 100;

export type Rating = 'good' | 'poor';
export type JobReport = { job: string; rating: Rating; reason: string; at: number; by: string };
// An assessor kept the card after reading the first `seen` reports. Only later reports count towards a new flag.
export type ReportReview = { seen: number; note: string; at: number; by: string };

export type ReportProblem = 'job_already_reported' | 'reason_needed' | 'too_many_reports';

const jobKey = (job: string) => job.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');

export function reportProblem(reports: JobReport[], next: Pick<JobReport, 'job' | 'rating' | 'reason'>): ReportProblem | null {
  if (reports.length >= MAX_REPORTS) return 'too_many_reports';
  // One report per job, so one bad day cannot be counted three times.
  if (reports.some((r) => jobKey(r.job) === jobKey(next.job))) return 'job_already_reported';
  if (next.rating === 'poor' && !next.reason.trim()) return 'reason_needed';
  return null;
}

export function poorStreak(reports: Pick<JobReport, 'rating'>[], seen = 0): number {
  const unseen = reports.slice(seen);
  const lastGood = unseen.findLastIndex((r) => r.rating === 'good');
  return unseen.length - lastGood - 1;
}

// A flag asks a person to look. It never withdraws the card by itself.
export function flagged(reports: Pick<JobReport, 'rating'>[], seen = 0): boolean {
  return poorStreak(reports, seen) >= POOR_STREAK;
}

export function tally(reports: Pick<JobReport, 'rating'>[]): { good: number; poor: number } {
  const good = reports.filter((r) => r.rating === 'good').length;
  return { good, poor: reports.length - good };
}
