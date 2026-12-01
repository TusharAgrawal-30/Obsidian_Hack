// Setu: the bridge between a HunarPass card (skill proven once, on test day) and HunarGo receipts
// (jobs proven every day, by customers). Pure functions; the clock is always passed in.
import { flagged, poorStreak, type JobReport } from './feedback.ts';

const DAY = 24 * 60 * 60 * 1000;
// A field proof this recent keeps the card live.
export const LIVE_MS = 90 * DAY;
// With no field proof for this long, the card fades: the test is old and nothing has confirmed it since.
export const FADE_MS = 180 * DAY;
export const REFERRAL_PROOFS = 3;
export const REFERRAL_TTL_MS = 60 * DAY;

// HunarPass's own marks, so a field photo is judged in the same words as a test-day video frame.
export type Mark = 'done' | 'not_done' | 'cant_tell';
export const MARKS: Mark[] = ['done', 'not_done', 'cant_tell'];

// One photo of one rubric step, taken on a real job before the work is closed up.
export type XrayShot = { sha256: string; mark: Mark; note: string; noteHi: string; by: 'ai' | 'none'; at: number };

// What a signed receipt says about the hidden work.
export type XrayRecord = { rubricId: string; steps: { id: string; sha256: string; mark: Mark; by: 'ai' | 'none' }[] };

export function xrayMissing(stepIds: string[], shots: Record<string, XrayShot> | undefined): string[] {
  return stepIds.filter((id) => !shots?.[id]);
}

export function xrayRecord(rubricId: string, stepIds: string[], shots: Record<string, XrayShot>): XrayRecord {
  return { rubricId, steps: stepIds.map((id) => ({ id, sha256: shots[id]!.sha256, mark: shots[id]!.mark, by: shots[id]!.by })) };
}

// A receipt with an X-ray, seen from the card's side.
export type FieldProof = {
  receiptId: string;
  issueId: string;
  at: number;
  guaranteeUntil: number | null;
  // The customer said the problem came back within the guarantee.
  cameBack: boolean;
  witness: 'on_site' | 'confirmed';
  marks: Mark[];
};

// Field proofs written as HunarPass job reports. A job counts only once its guarantee has run out:
// the work held for 30 days (good), or the customer called it back (poor).
export function fieldReports(proofs: FieldProof[], now: number): JobReport[] {
  return [...proofs]
    .sort((a, b) => a.at - b.at)
    .flatMap((p): JobReport[] => {
      if (p.cameBack) return [{ job: p.receiptId, rating: 'poor', reason: 'The problem came back within the 30-day guarantee', at: p.at, by: 'HunarGo customer' }];
      const settled = p.guaranteeUntil === null ? p.at : p.guaranteeUntil;
      if (settled > now) return [];
      return [{ job: p.receiptId, rating: 'good', reason: 'Held for the full guarantee', at: settled, by: 'HunarGo customer' }];
    });
}

export type PulseStatus = 'live' | 'test_only' | 'fading' | 'under_review' | 'revoked';

export type Pulse = {
  status: PulseStatus;
  // Whether HunarGo may send this card's gated jobs to the worker.
  usable: boolean;
  lastProvenAt: number;
  fadesAt: number;
  proofs: number;
  held: number;
  cameBack: number;
  pending: number;
  stepsDone: number;
  stepsShown: number;
  poorStreak: number;
  reports: JobReport[];
};

export function pulse(card: { issuedAt: number; revoked: boolean }, proofs: FieldProof[], now: number): Pulse {
  const reports = fieldReports(proofs, now);
  const kept = proofs.filter((p) => !p.cameBack);
  const lastProvenAt = Math.max(card.issuedAt, ...kept.map((p) => p.at));
  const fadesAt = lastProvenAt + FADE_MS;
  const marks = proofs.flatMap((p) => p.marks);
  const streak = poorStreak(reports);
  let status: PulseStatus;
  if (card.revoked) status = 'revoked';
  // The same rule HunarPass applies to employer reports: three poor in a row asks an assessor to look.
  else if (flagged(reports)) status = 'under_review';
  else if (kept.some((p) => now - p.at <= LIVE_MS)) status = 'live';
  else if (now > fadesAt) status = 'fading';
  else status = 'test_only';
  return {
    status,
    usable: status === 'live' || status === 'test_only',
    lastProvenAt,
    fadesAt,
    proofs: proofs.length,
    held: reports.filter((r) => r.rating === 'good').length,
    cameBack: proofs.filter((p) => p.cameBack).length,
    pending: proofs.filter((p) => !p.cameBack && p.guaranteeUntil !== null && p.guaranteeUntil > now).length,
    stepsDone: marks.filter((m) => m === 'done').length,
    stepsShown: marks.length,
    poorStreak: streak,
    reports,
  };
}

// A clean proof: the customer was there, nothing came back, and no step was marked not done.
export function cleanProof(p: FieldProof): boolean {
  return !p.cameBack && p.witness === 'on_site' && p.marks.length > 0 && !p.marks.includes('not_done');
}

// From HunarGo to HunarPass: field work that earns a worker a place at the test.
export function referral(proofs: FieldProof[]): { clean: number; needed: number; ready: boolean; receiptIds: string[] } {
  const clean = proofs.filter(cleanProof).sort((a, b) => b.at - a.at);
  return { clean: clean.length, needed: REFERRAL_PROOFS, ready: clean.length >= REFERRAL_PROOFS, receiptIds: clean.slice(0, 5).map((p) => p.receiptId) };
}

// The id at the end of a HunarPass card link (https://…/c/<id>), or a bare id.
export function cardIdFrom(link: string): string | null {
  const s = link.trim();
  const m = /(?:^|\/c\/)([A-Za-z0-9_-]{4,64})\/?(?:[?#].*)?$/.exec(s);
  if (!m) return null;
  if (s.includes('/') && !/\/c\//.test(s)) return null;
  return m[1]!;
}

// A card says "Ramesh K"; the worker's account says "Ramesh Kumar". The first names must agree.
export function sameWorker(cardName: string, accountName: string): boolean {
  const first = (s: string) => s.trim().split(/\s+/u)[0]?.toLocaleLowerCase('en-IN') ?? '';
  return first(cardName) !== '' && first(cardName) === first(accountName);
}
