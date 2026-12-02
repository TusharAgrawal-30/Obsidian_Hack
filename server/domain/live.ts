export const MAX_RECORDING_S = 180;

const SIDES = [
  { en: 'left', hand: 'बाएँ', ear: 'बायाँ', palm: 'बाईं' },
  { en: 'right', hand: 'दाएँ', ear: 'दायाँ', palm: 'दाईं' },
];
// Enough variants that nobody can keep a clip ready for each one. Each comes in English and Hindi.
export const CHALLENGES: { en: string; hi: string }[] = SIDES.flatMap((side) => [
  ...[1, 2, 3, 4, 5].map((n) => ({
    en: `Hold up ${n} ${n === 1 ? 'finger' : 'fingers'} on your ${side.en} hand`,
    hi: `${side.hand} हाथ की ${n} ${n === 1 ? 'उँगली' : 'उँगलियाँ'} उठाएँ`,
  })),
  { en: `Touch your ${side.en} ear`, hi: `अपना ${side.ear} कान छुएँ` },
  { en: `Show your ${side.en} palm to the camera`, hi: `अपनी ${side.palm} हथेली कैमरे को दिखाएँ` },
  { en: `Touch your nose with your ${side.en} hand`, hi: `${side.hand} हाथ से अपनी नाक छुएँ` },
  { en: `Give a thumbs up with your ${side.en} hand`, hi: `${side.hand} हाथ से अंगूठा ऊपर करके दिखाएँ` },
]);

// hi is missing on recordings made before the Hindi screens.
export type Challenge = { text: string; hi?: string; atS: number };

// Revealed only during recording, at a time the worker cannot predict, so no earlier video can contain it.
export function pickChallenge(random: () => number): Challenge {
  const picked = CHALLENGES[Math.floor(random() * CHALLENGES.length)]!;
  return { text: picked.en, hi: picked.hi, atS: 10 + Math.floor(random() * 21) };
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
