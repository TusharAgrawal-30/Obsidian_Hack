import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { CodeCheck, Outcome, StepMark } from './domain/score.ts';

export const DATA_DIR = join(import.meta.dirname, '..', '.data');
const DB_FILE = join(DATA_DIR, 'db.json');

export type Session = {
  id: string;
  workerName: string;
  batch: string;
  rubricId: string;
  witnessId: string;
  consent: boolean;
  code: string;
  issuedAt: number;
  usedAt: number | null;
};

export type ReuseMatch = { assessmentId: string; workerName: string; batch: string; ratio: number };

export type Assessment = {
  id: string;
  sessionId: string;
  workerName: string;
  batch: string;
  rubricId: string;
  witnessId: string;
  consent: boolean;
  code: string;
  source: 'camera' | 'file';
  sha256: string;
  frameCount: number;
  hashes: string[];
  codeCheck: CodeCheck;
  heard: string | null;
  reusedFrom: ReuseMatch | null;
  createdAt: number;
  review: { marks: Record<string, StepMark>; outcome: Outcome; reviewedAt: number } | null;
  credentialId: string | null;
};

export type StoredCredential = { payload: CredentialPayload; signature: string };

export type CredentialPayload = {
  v: 1;
  id: string;
  assessmentId: string;
  worker: string;
  trade: string;
  task: string;
  batch: string;
  outcome: 'pass';
  steps: { id: string; label: string; mark: StepMark['mark']; at: number | null }[];
  codeCheck: CodeCheck;
  source: 'camera' | 'file';
  witness: { name: string; role: string };
  videoSha256: string;
  issuedAt: string;
};

type Db = {
  sessions: Record<string, Session>;
  assessments: Record<string, Assessment>;
  credentials: Record<string, StoredCredential>;
};

// Read on every call so a hand-edited db.json (the tamper demo) shows up without a restart.
export function load(): Db {
  if (!existsSync(DB_FILE)) return { sessions: {}, assessments: {}, credentials: {} };
  return JSON.parse(readFileSync(DB_FILE, 'utf8')) as Db;
}

export function save(db: Db): void {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, DB_FILE);
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}
