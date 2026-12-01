import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { faceWindows } from './domain/face.ts';
import { FRAME_H, FRAME_W, frameHash } from './domain/fingerprint.ts';

const run = promisify(execFile);
// Hosted functions have no system ffmpeg, so use the ffmpeg-static binary when it is installed.
function ffmpegBinary(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    return (createRequire(import.meta.url)('ffmpeg-static') as string | null) ?? 'ffmpeg';
  } catch {
    return 'ffmpeg';
  }
}

const FFMPEG = ffmpegBinary();
const MAX_SECONDS = 180;

async function ffmpeg(args: string[], encoding: 'buffer' | 'utf8' = 'utf8') {
  return run(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...args], {
    encoding,
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
  });
}

// An uploaded file is read only as the video type it claims to be, and only from disk. Without this, ffmpeg
// would follow a playlist disguised as a video to other files or network addresses.
function source(video: string): string[] {
  return ['-protocol_whitelist', 'file', '-f', extname(video) === '.webm' ? 'matroska' : 'mov', '-i', video];
}

// ffmpeg ran and rejected the file, as opposed to being missing or timing out.
export function isUnreadableVideo(err: unknown): boolean {
  return err instanceof Error && 'code' in err && typeof err.code === 'number';
}

// One thumbnail per second for the contact sheet; frame n (from 1) shows second n - 1.
export async function writeThumbnails(video: string, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  await ffmpeg([...source(video), '-t', String(MAX_SECONDS), '-vf', 'fps=1,scale=360:-2', '-q:v', '5', join(dir, '%03d.jpg')]);
}

// Hex hashes, or '' for flat frames that carry no fingerprint.
export async function frameHashes(video: string): Promise<string[]> {
  const { stdout } = await ffmpeg(
    [...source(video), '-t', String(MAX_SECONDS), '-vf', `fps=1,scale=${FRAME_W}:${FRAME_H},format=gray`, '-f', 'rawvideo', 'pipe:1'],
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
    await ffmpeg(['-y', ...source(video), '-t', '30', '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', out]);
    return true;
  } catch {
    return false;
  }
}

// Larger stills from the start and the end, where the worker faces the camera.
export async function writeFaceFrames(video: string, dir: string, seconds: number): Promise<void> {
  mkdirSync(dir, { recursive: true });
  // One still every three seconds: enough to catch a clear face without slowing the check on a phone.
  const still = ['-vf', 'fps=1/3,scale=640:-2', '-q:v', '4'];
  const windows = faceWindows(seconds);
  for (const part of ['start', 'end'] as const) {
    const { from, length } = windows[part];
    await ffmpeg([...source(video), '-ss', String(from), '-t', String(length), ...still, join(dir, `${part}-%02d.jpg`)]);
  }
}
