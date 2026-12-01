import type { Card } from './api.ts';

type Facts = Pick<Card['card'], 'source' | 'live' | 'face' | 'idSeen'>;

export function videoStatement({ live, source }: Facts): string {
  if (live === 'live') return 'Recorded live in the app';
  if (live === 'not_live') return 'Recorded in the app, not shown to be live';
  if (live === 'file' || source === 'file') return 'Uploaded file, not recorded live';
  return 'Recorded in the app';
}

// A card claims only the checks recorded in its own signed data.
export function identityStatement({ face, idSeen }: Facts): string {
  if (!face) return 'This card was issued without a recorded identity check.';
  if (idSeen && idSeen !== 'none') {
    return "The witness checked the worker's photo ID in person and compared their photo with the video.";
  }
  return "The witness compared their photo of the worker with the video. No photo ID was recorded.";
}
