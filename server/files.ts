import { createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { copyFile, cp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { authSecret } from './keys.ts';
import { DATA_DIR } from './store.ts';
import { download, removeObjects, signedUploadUrl, signedUrls, supabaseConfigured, upload, uploadDir } from './supabase.ts';

export const MEDIA_DIR = join(DATA_DIR, 'media');
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
// Media links expire quickly so withdrawing or deleting a card takes effect within minutes.
export const LINK_SECONDS = 600;

export const VIDEO_TYPES: Record<string, string> = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
const TYPE_OF_EXT: Record<string, string> = { webm: 'video/webm', mp4: 'video/mp4', mov: 'video/quicktime', jpg: 'image/jpeg' };

export function typeOf(name: string): string {
  return TYPE_OF_EXT[name.split('.').pop() ?? ''] ?? 'application/octet-stream';
}

export type UploadTarget = { url: string; method: 'PUT'; headers: Record<string, string> };

// Every stored object is addressed by a path like "a_x/frames/001.jpg"; ids and fixed names only, never user text.
export type Files = {
  put(path: string, data: Buffer, type: string): Promise<void>;
  fetch(path: string, dest: string): Promise<boolean>;
  // Persists every file in a local folder under a path prefix.
  publishDir(dir: string, prefix: string): Promise<void>;
  links(paths: string[]): Promise<string[]>;
  remove(paths: string[]): Promise<void>;
  // Where a browser sends a file upload directly.
  uploadTarget(sessionId: string, path: string, contentType: string): Promise<UploadTarget>;
  workDir(id: string): string;
};

export function frameNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${String(i + 1).padStart(3, '0')}.jpg`);
}

function linkMac(path: string, expires: number): string {
  return createHmac('sha256', authSecret).update(`media:${path}:${expires}`).digest('base64url');
}

export function localLinkValid(path: string, expires: number, mac: string, now: number): boolean {
  if (!(expires > now)) return false;
  const expected = Buffer.from(linkMac(path, expires));
  const given = Buffer.from(mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const local: Files = {
  async put(path, data) {
    const file = join(MEDIA_DIR, path);
    mkdirSync(dirname(file), { recursive: true });
    await writeFile(file, data);
  },
  async fetch(path, dest) {
    const file = join(MEDIA_DIR, path);
    if (!existsSync(file)) return false;
    await copyFile(file, dest);
    return true;
  },
  async publishDir(dir, prefix) {
    const target = join(MEDIA_DIR, prefix);
    if (dir !== target) await cp(dir, target, { recursive: true });
  },
  async links(paths) {
    const expires = Date.now() + LINK_SECONDS * 1000;
    return paths.map((p) => `/media/${p}?e=${expires}&s=${linkMac(p, expires)}`);
  },
  async remove(paths) {
    await Promise.all(paths.map((p) => rm(join(MEDIA_DIR, p), { recursive: true, force: true })));
  },
  async uploadTarget(sessionId, _path, contentType) {
    return { url: `/api/sessions/${sessionId}/file`, method: 'PUT', headers: { 'content-type': contentType } };
  },
  workDir: (id) => join(MEDIA_DIR, id),
};

const hosted: Files = {
  async put(path, data, type) {
    await upload(path, data, type);
  },
  fetch: download,
  async publishDir(dir, prefix) {
    await uploadDir(dir, prefix, typeOf);
    await rm(dir, { recursive: true, force: true });
  },
  async links(paths) {
    return signedUrls(paths, LINK_SECONDS);
  },
  remove: removeObjects,
  async uploadTarget(_sessionId, path, contentType) {
    return { url: await signedUploadUrl(path), method: 'PUT', headers: { 'content-type': contentType } };
  },
  workDir: (id) => join(tmpdir(), 'hunarpass', id),
};

export const files: Files = supabaseConfigured() ? hosted : local;

export async function listDir(dir: string): Promise<string[]> {
  return existsSync(dir) ? (await readdir(dir)).sort() : [];
}
