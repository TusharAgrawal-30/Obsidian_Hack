import type { ChallengeMark, SamePerson, Step, StepMark } from './api.ts';

// Not a valid step id, so it cannot clash with one.
export const CHALLENGE = ':challenge';

// id names what to select on the review page; null points at the identity section.
export type Missing = { id: string | null; text: string };

type Identity = { compared: boolean; samePerson: SamePerson | null; noteNeeded: boolean };

// What the server would refuse a signature for, said before the assessor presses the button.
// challenge is undefined when the video had no on-screen instruction.
export function missingFromReview(
  steps: Pick<Step, 'id' | 'physicalTest'>[],
  marks: Record<string, StepMark>,
  challenge: ChallengeMark | null | undefined,
  identity: Identity,
): Missing[] {
  const missing: Missing[] = [];
  if (!identity.compared) missing.push({ id: null, text: 'Compare faces' });
  else if (identity.samePerson === null) missing.push({ id: null, text: 'Answer whether it is the same person' });
  else if (identity.noteNeeded) missing.push({ id: null, text: 'Write how you confirmed who did the task' });
  steps.forEach((s, i) => {
    const m = marks[s.id];
    if (!m) missing.push({ id: s.id, text: `Step ${i + 1}: choose Done, Not done or Can't tell` });
    else if (s.physicalTest && m.mark === 'done' && m.at === null) {
      missing.push({ id: s.id, text: `Step ${i + 1}: click the frame that shows this test` });
    }
  });
  if (challenge === null) missing.push({ id: CHALLENGE, text: 'Instruction: say whether the worker did it' });
  else if (challenge?.mark === 'done' && challenge.at === null) {
    missing.push({ id: CHALLENGE, text: 'Instruction: click the frame that shows it' });
  }
  return missing;
}
