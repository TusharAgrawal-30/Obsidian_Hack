import type { SignedCard } from './api.ts';
import type { TextKey } from './i18n.ts';

type Facts = Pick<SignedCard['card'], 'source' | 'live' | 'face' | 'idSeen'>;

export function videoStatement({ live, source }: Facts): TextKey {
  if (live === 'live') return 'video_live';
  if (live === 'not_live') return 'video_not_live';
  if (live === 'file' || source === 'file') return 'video_file';
  return 'video_app';
}

// A card claims only the checks recorded in its own signed data.
export function identityStatement({ face, idSeen }: Facts): TextKey {
  if (!face) return 'identity_none';
  return idSeen && idSeen !== 'none' ? 'identity_id' : 'identity_photo';
}
