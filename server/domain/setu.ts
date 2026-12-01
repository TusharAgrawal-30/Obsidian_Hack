// Setu: what HunarPass accepts from HunarGo, the repair app where workers carry their cards.
//
// HunarGo signs two things with its own Ed25519 key, and HunarPass checks both itself:
// - a field record for one card: the jobs done since the test, written as HunarPass job reports;
// - a referral: a worker without a card whose field work has earned a place at the test.
// Nothing here trusts HunarGo's own verdicts. The review rule is applied again to the signed reports.
import { z } from 'zod';

export const REVIEW_AFTER = 3;

const report = z.object({
  job: z.string().max(80),
  rating: z.enum(['good', 'poor']),
  reason: z.string().max(300),
  at: z.number(),
  by: z.string().max(80),
});
export type JobReport = z.infer<typeof report>;

const field = z.object({
  v: z.literal(1),
  kind: z.literal('hunargo_field'),
  credentialId: z.string().max(64),
  status: z.enum(['live', 'test_only', 'fading', 'under_review', 'revoked']),
  proofs: z.number().int().min(0),
  held: z.number().int().min(0),
  cameBack: z.number().int().min(0),
  pending: z.number().int().min(0),
  stepsDone: z.number().int().min(0),
  stepsShown: z.number().int().min(0),
  poorStreak: z.number().int().min(0),
  lastProvenAt: z.string().max(40),
  reports: z.array(report).max(500),
  checkedAt: z.string().max(40),
});
export type FieldRecord = z.infer<typeof field>;

const referral = z.object({
  v: z.literal(1),
  id: z.string().max(64),
  kind: z.literal('hunarpass_referral'),
  worker: z.object({ id: z.string().max(64), name: z.string().max(80) }),
  rubricId: z.string().max(60),
  task: z.string().max(300),
  proofs: z
    .array(
      z.object({
        receiptId: z.string().max(64),
        issueId: z.string().max(80),
        issuedAt: z.string().max(40),
        witness: z.string().max(40),
        marks: z.array(z.enum(['done', 'not_done', 'cant_tell'])).max(20),
      }),
    )
    .max(10),
  demand: z.object({ jobs30d: z.number(), liveCardsNearby: z.number(), radiusKm: z.number() }),
  issuedAt: z.string().max(40),
  expiresAt: z.string().max(40),
});
export type Referral = z.infer<typeof referral>;

// Poor reports in a row, newest last. The same rule HunarPass applies to employer reports.
export function poorRun(reports: JobReport[]): number {
  let run = 0;
  for (const r of [...reports].sort((a, b) => a.at - b.at)) run = r.rating === 'poor' ? run + 1 : 0;
  return run;
}

export type FieldCheck =
  | { ok: true; field: FieldRecord; poorRun: number; needsReview: boolean }
  | { ok: false; error: 'malformed' | 'invalid_signature' | 'wrong_card' };

export function checkField(payload: unknown, signatureOk: boolean, credentialId: string): FieldCheck {
  const parsed = field.safeParse(payload);
  if (!parsed.success) return { ok: false, error: 'malformed' };
  if (!signatureOk) return { ok: false, error: 'invalid_signature' };
  if (parsed.data.credentialId !== credentialId) return { ok: false, error: 'wrong_card' };
  const run = poorRun(parsed.data.reports);
  return { ok: true, field: parsed.data, poorRun: run, needsReview: run >= REVIEW_AFTER };
}

export type ReferralCheck =
  | { ok: true; referral: Referral; cleanJobs: number }
  | { ok: false; error: 'malformed' | 'invalid_signature' | 'wrong_referral' | 'expired' | 'unknown_task' | 'not_enough_jobs' };

export const REFERRAL_JOBS = 3;

// A job counts when the customer was on site and no step was marked not done.
const clean = (p: Referral['proofs'][number]) => p.witness === 'on_site' && p.marks.length > 0 && !p.marks.includes('not_done');

export function checkReferral(payload: unknown, signatureOk: boolean, id: string, rubricIds: string[], now: number): ReferralCheck {
  const parsed = referral.safeParse(payload);
  if (!parsed.success) return { ok: false, error: 'malformed' };
  if (!signatureOk) return { ok: false, error: 'invalid_signature' };
  const r = parsed.data;
  if (r.id !== id) return { ok: false, error: 'wrong_referral' };
  if (!(Date.parse(r.expiresAt) > now)) return { ok: false, error: 'expired' };
  if (!rubricIds.includes(r.rubricId)) return { ok: false, error: 'unknown_task' };
  const cleanJobs = r.proofs.filter(clean).length;
  if (cleanJobs < REFERRAL_JOBS) return { ok: false, error: 'not_enough_jobs' };
  return { ok: true, referral: r, cleanJobs };
}
