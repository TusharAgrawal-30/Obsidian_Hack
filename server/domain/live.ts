export const MAX_RECORDING_S = 180;

const SIDES = ['left', 'right'];
// Enough variants that nobody can keep a clip ready for each one.
const CHALLENGES = SIDES.flatMap((side) => [
  ...[1, 2, 3, 4, 5].map((n) => `Hold up ${n} ${n === 1 ? 'finger' : 'fingers'} on your ${side} hand`),
  `Touch your ${side} ear`,
  `Show your ${side} palm to the camera`,
  `Touch your nose with your ${side} hand`,
  `Give a thumbs up with your ${side} hand`,
]);

export type Challenge = { text: string; atS: number };

// Revealed only during recording, at a time the worker cannot predict, so no earlier video can contain it.
export function pickChallenge(random: () => number): Challenge {
  return {
    text: CHALLENGES[Math.floor(random() * CHALLENGES.length)]!,
    atS: 10 + Math.floor(random() * 21),
  };
}

export type Recording = {
  startedAt: number;
  contentType: string;
  chunks: { at: number; size: number }[];
  challenge: Challenge;
  challengeShownAt: number | null;
};

export type LiveProblem = 'no_chunks' | 'faster_than_real_time' | 'challenge_not_shown';

// Allowance for the gap between the server noting the start and the phone's recorder starting.
const SLACK_S = 4;

export function liveProblems(rec: Recording, videoSeconds: number): LiveProblem[] {
  const problems: LiveProblem[] = [];
  const last = rec.chunks.at(-1);
  if (!last) return ['no_chunks'];
  // A video cannot hold more seconds than passed between the start and its last piece arriving.
  if (videoSeconds > (last.at - rec.startedAt) / 1000 + SLACK_S) problems.push('faster_than_real_time');
  if (rec.challengeShownAt === null) problems.push('challenge_not_shown');
  return problems;
}

export function challengeOffsetS(rec: Recording): number | null {
  return rec.challengeShownAt === null ? null : Math.round((rec.challengeShownAt - rec.startedAt) / 1000);
}

// The marked frame must fall after the instruction appeared, within the time it takes to act on it.
export function challengeTimeOk(markAtS: number, shownAtS: number): boolean {
  return markAtS >= shownAtS - 2 && markAtS <= shownAtS + 20;
}
