import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Assessment } from '../store.ts';

// Derived from the card id rather than stored, so the assessor can show the worker the link again later.
export function deleteKey(credentialId: string, secret: string): string {
  return createHmac('sha256', secret).update(`delete:${credentialId}`).digest('base64url').slice(0, 32);
}

export function deleteKeyValid(credentialId: string, given: string, secret: string): boolean {
  const expected = Buffer.from(deleteKey(credentialId, secret));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function frameNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${String(i + 1).padStart(3, '0')}.jpg`);
}

export function facePaths(a: Pick<Assessment, 'id' | 'faceFrames'>, part: 'start' | 'end'): string[] {
  return Array.from({ length: a.faceFrames[part] }, (_, i) => `${a.id}/faces/${part}-${String(i + 1).padStart(2, '0')}.jpg`);
}

type Stored = Pick<Assessment, 'id' | 'frameCount' | 'faceFrames' | 'videoExt' | 'publicFrames'>;

// Every file kept for one assessment.
export function assessmentFiles(a: Stored): string[] {
  return [
    `${a.id}/video.${a.videoExt}`,
    `${a.id}/photo.jpg`,
    ...frameNames(a.frameCount).map((f) => `${a.id}/frames/${f}`),
    ...facePaths(a, 'start'),
    ...facePaths(a, 'end'),
    ...Object.values(a.publicFrames),
  ];
}

// What stays after the worker deletes their data: the marks, and the frame fingerprints, which cannot be
// turned back into pictures but stop the same video from being submitted again for someone else.
export function scrubbed(a: Assessment, now: number): Assessment {
  return {
    ...a,
    workerName: '',
    heard: null,
    face: null,
    faceEmbedding: null,
    faceFrames: { start: 0, end: 0 },
    publicFrames: {},
    deletedAt: now,
  };
}
