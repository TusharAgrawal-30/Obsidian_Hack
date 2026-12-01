import type { Rubric } from './rubric.ts';

export type Mark = 'done' | 'not_done' | 'cant_tell';
export type StepMark = { mark: Mark; at: number | null };
export type Outcome = 'pass' | 'not_passed' | 'retake';
export type CodeCheck = 'heard' | 'not_heard' | 'not_checked';

// A clear failure on a critical step outranks an unclear one: the worker failed, not the camera.
export function outcome(rubric: Rubric, marks: Record<string, StepMark>): Outcome {
  const critical = rubric.steps.filter((s) => s.critical).map((s) => marks[s.id]?.mark);
  if (critical.includes('not_done')) return 'not_passed';
  if (critical.includes('cant_tell')) return 'retake';
  return 'pass';
}

export function missingSteps(rubric: Rubric, marks: Record<string, StepMark>): string[] {
  return rubric.steps.filter((s) => !marks[s.id]).map((s) => s.id);
}

// A physical test is only evidence if the witness can point to the moment in the video.
export function testsWithoutTime(rubric: Rubric, marks: Record<string, StepMark>): string[] {
  return rubric.steps
    .filter((s) => s.physicalTest && marks[s.id]?.mark === 'done' && marks[s.id]?.at == null)
    .map((s) => s.id);
}

export type Blocker = 'reused_video' | 'code_not_heard';

export function issueBlockers(reusedFrom: string | null, codeCheck: CodeCheck): Blocker[] {
  const blockers: Blocker[] = [];
  if (reusedFrom) blockers.push('reused_video');
  if (codeCheck === 'not_heard') blockers.push('code_not_heard');
  return blockers;
}
