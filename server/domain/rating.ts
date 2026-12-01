// Ratings from 1 to 5. A newcomer starts near the prior instead of at zero or five, so one bad
// or lucky first job does not decide who gets the next ping.
export const PRIOR_MEAN = 4;
export const PRIOR_WEIGHT = 3;

export type RatingSum = { sum: number; count: number };

export const NO_RATINGS: RatingSum = { sum: 0, count: 0 };

export function validStars(stars: unknown): stars is number {
  return Number.isInteger(stars) && (stars as number) >= 1 && (stars as number) <= 5;
}

export function addRating(r: RatingSum, stars: number): RatingSum {
  if (!validStars(stars)) throw new Error('stars must be 1 to 5');
  return { sum: r.sum + stars, count: r.count + 1 };
}

export function bayes(r: RatingSum): number {
  return (r.sum + PRIOR_MEAN * PRIOR_WEIGHT) / (r.count + PRIOR_WEIGHT);
}

// What people see: the plain average, or nothing until someone has rated.
export function shown(r: RatingSum): number | null {
  return r.count ? Math.round((r.sum / r.count) * 10) / 10 : null;
}
