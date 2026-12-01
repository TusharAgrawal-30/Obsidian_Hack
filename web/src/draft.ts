import type { ChallengeMark, SamePerson, StepMark } from './api.ts';

export type Draft = {
  marks: Record<string, StepMark>;
  challenge: ChallengeMark | null;
  samePerson: SamePerson | null;
  faceNote: string;
};

const key = (assessmentId: string) => `hunarpass-review:${assessmentId}`;

// A phone may drop the tab or reload it mid-review; storage can be unavailable, and the review works without it.
export function readDraft(assessmentId: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(key(assessmentId)) ?? 'null') as Draft | null;
  } catch {
    return null;
  }
}

export function saveDraft(assessmentId: string, draft: Draft | null): void {
  try {
    if (draft) sessionStorage.setItem(key(assessmentId), JSON.stringify(draft));
    else sessionStorage.removeItem(key(assessmentId));
  } catch {
    return;
  }
}
