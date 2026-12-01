import { looksReused, reuseRatio } from './domain/fingerprint.ts';
import { displayName } from './domain/credential.ts';
import type { Assessment, ReuseMatch } from './store.ts';

// Stored hashes are hex strings; '' marks a flat frame with no fingerprint.
export function decodeHashes(hashes: string[]): Uint8Array[] {
  return hashes.filter(Boolean).map((h) => new Uint8Array(Buffer.from(h, 'hex')));
}

// Another organisation's batch name is not the viewer's to see.
export function findReuse(fresh: Uint8Array[], others: Assessment[], orgId: string): ReuseMatch | null {
  let best: ReuseMatch | null = null;
  for (const other of others) {
    const earlier = decodeHashes(other.hashes);
    if (!looksReused(fresh, earlier)) continue;
    const ratio = reuseRatio(fresh, earlier);
    if (!best || ratio > best.ratio) {
      const batch = other.orgId === orgId ? other.batch : '';
      best = { assessmentId: other.id, workerName: displayName(other.workerName), batch, ratio };
    }
  }
  return best;
}
