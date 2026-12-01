import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FRAME_H, FRAME_W, frameHash } from './domain/fingerprint.ts';

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
const MAX_SECONDS = 180;

async function ffmpeg(args: string[], encoding: 'buffer' | 'utf8' = 'utf8') {
  return run(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...args], {
    encoding,
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
  });
}

// One thumbnail per second for the contact sheet; frame n (from 1) shows second n - 1.
export async function writeThumbnails(video: string, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  await ffmpeg(['-i', video, '-t', String(MAX_SECONDS), '-vf', 'fps=1,scale=360:-2', '-q:v', '5', join(dir, '%03d.jpg')]);
}

// Hex hashes, or '' for flat frames that carry no fingerprint.
export async function frameHashes(video: string): Promise<string[]> {
  const { stdout } = await ffmpeg(
    ['-i', video, '-t', String(MAX_SECONDS), '-vf', `fps=1,scale=${FRAME_W}:${FRAME_H},format=gray`, '-f', 'rawvideo', 'pipe:1'],
    'buffer',
  );
  const bytes = stdout as unknown as Buffer;
  const size = FRAME_W * FRAME_H;
  const hashes: string[] = [];
  for (let i = 0; i + size <= bytes.length; i += size) {
    const h = frameHash(new Uint8Array(bytes.subarray(i, i + size)));
    hashes.push(h === null ? '' : Buffer.from(h).toString('hex'));
  }
  return hashes;
}

export async function extractAudio(video: string, out: string): Promise<boolean> {
  try {
    await ffmpeg(['-y', '-i', video, '-t', '30', '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', out]);
    return true;
  } catch {
    return false;
  }
}
