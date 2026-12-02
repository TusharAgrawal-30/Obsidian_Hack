import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { CodeCheck, Outcome, StepMark } from './domain/score.ts';
import type { JobReport, ReportReview } from './domain/feedback.ts';
import type { LiveProblem, Recording } from './domain/live.ts';
import type { FaceResult, SamePerson } from './domain/face.ts';
import type { RequestStatus } from './domain/request.ts';

export const DATA_DIR = process.env.HUNARPASS_DATA_DIR ?? join(import.meta.dirname, '..', '.data');
const DB_FILE = join(DATA_DIR, 'db.json');

export type Organisation = {
  id: string;
  name: string;
  kind: 'agency' | 'employer';
  // Compare each new face with earlier workers of the same agency. Off unless the agency turns it on.
  faceSearch?: boolean;
  // Employers only: the agency that carries out their requests, and the requests they can still make.
  agencyId?: string;
  credits?: number;
  createdAt: number;
};

export type Member = {
  id: string;
  orgId: string;
  email: string;
  name: string;
  role: string;
  passwordHash: string;
  // Times of recent sign-in attempts, kept with the account so every server instance sees them.
  attempts?: number[];
  createdAt: number;
};

export type Session = {
  id: string;
  orgId: string;
  assessorId: string;
  workerName: string;
  batch: string;
  rubricId: string;
  consent: boolean;
  idSeen: string;
  // The employer request this session carries out, if any.
  requestId?: string | null;
  code: string;
  issuedAt: number;
  // Set when the recording or file upload begins.
  startedAt?: number | null;
  processingAt?: number | null;
  assessmentId?: string | null;
  usedAt: number | null;
  hasPhoto: boolean;
  uploadExt: string | null;
  recording: Recording | null;
  createdAt: number;
};

export type LiveCheck = { status: 'live' | 'not_live' | 'file'; problems: LiveProblem[]; challenge: string | null; challengeAtS: number | null };

export type FaceCheck = {
  result: FaceResult;
  scores: { startVsPhoto: number | null; endVsPhoto: number | null; startVsEnd: number | null };
  samePerson: SamePerson | null;
  note: string | null;
  lookalikes: { workerName: string; batch: string; score: number }[];
};

export type ReuseMatch = { assessmentId: string; workerName: string; batch: string; ratio: number };

export type Assessment = {
  id: string;
  sessionId: string;
  orgId: string;
  assessorId: string;
  workerName: string;
  batch: string;
  rubricId: string;
  consent: boolean;
  code: string;
  source: 'camera' | 'file';
  live: LiveCheck;
  idSeen: string;
  sha256: string;
  videoExt: string;
  frameCount: number;
  faceFrames: { start: number; end: number };
  face: FaceCheck | null;
  faceEmbedding: number[] | null;
  publicFrames: Record<string, string>;
  hashes: string[];
  codeCheck: CodeCheck;
  heard: string | null;
  reusedFrom: ReuseMatch | null;
  createdAt: number;
  review: { marks: Record<string, StepMark>; outcome: Outcome; reviewedAt: number } | null;
  credentialId: string | null;
  requestId?: string | null;
  // Set when the worker deleted their data through the card's delete link.
  deletedAt?: number | null;
};

export type CredentialPayload = {
  v: 1 | 2;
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
  live?: LiveCheck['status'];
  challenge?: { text: string; at: number } | null;
  face?: 'witness_confirmed';
  idSeen?: string;
  witness: { name: string; role: string };
  videoSha256: string;
  // Present when the task's steps have not yet been reviewed by a trade assessor.
  draftRubric?: true;
  rubricId?: string;
  issuedAt: string;
};

export type Revocation = { at: number; reason: string; by: string };

// Revocation sits outside the signed payload: the issuer can withdraw a card without re-signing it.
// After the worker deletes their data only a stub stays, so old QR codes say what happened.
export type StoredCredential = {
  id: string;
  orgId: string;
  payload: CredentialPayload | null;
  signature: string | null;
  revoked: Revocation | null;
  deleted?: { at: number } | null;
  reports?: JobReport[];
  reviewed?: ReportReview | null;
  createdAt: number;
};

export type AssessmentRequest = {
  id: string;
  employerId: string;
  employerName: string;
  agencyId: string;
  requestedBy: string;
  workerName: string;
  // Ten-digit Indian mobile number, so the agency can reach the worker. Removed once the card is issued.
  phone: string | null;
  rubricId: string;
  note: string;
  status: RequestStatus;
  sessionId: string | null;
  credentialId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type Docs = {
  sessions: Session;
  assessments: Assessment;
  credentials: StoredCredential;
  organisations: Organisation;
  members: Member;
  requests: AssessmentRequest;
};
export type Kind = keyof Docs;

// Counts changes to a document, so a writer holding an old copy cannot overwrite a newer one.
export type Versioned<T> = T & { rev?: number };

export class StoreBusy extends Error {}

export type Store = {
  get<K extends Kind>(kind: K, id: string): Promise<Docs[K] | null>;
  // Creates or replaces. To change an existing document use update.
  put<K extends Kind>(kind: K, doc: Docs[K]): Promise<void>;
  // Applies change to the latest copy. change may run more than once and may throw to abandon the write.
  update<K extends Kind>(kind: K, id: string, change: (doc: Docs[K]) => Docs[K]): Promise<Docs[K] | null>;
  // Equality on one top-level field; createdAfter limits by createdAt (milliseconds).
  find<K extends Kind>(kind: K, field: string, value: string, createdAfter?: number): Promise<Docs[K][]>;
};

type Db = { [K in Kind]: Record<string, Docs[K]> };

const EMPTY: Db = { sessions: {}, assessments: {}, credentials: {}, organisations: {}, members: {}, requests: {} };

// Read on every call so a hand-edited db.json (the tamper demo) shows up without a restart.
function load(): Db {
  if (!existsSync(DB_FILE)) return structuredClone(EMPTY);
  return { ...structuredClone(EMPTY), ...(JSON.parse(readFileSync(DB_FILE, 'utf8')) as Partial<Db>) };
}

function save(db: Db): void {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, DB_FILE);
}

export function matches(doc: object, field: string, value: string, createdAfter?: number): boolean {
  const fields = doc as Record<string, unknown>;
  if (String(fields[field]) !== value) return false;
  return createdAfter === undefined || Number(fields.createdAt) >= createdAfter;
}

export const localStore: Store = {
  async get(kind, id) {
    const table = load()[kind];
    return Object.hasOwn(table, id) ? table[id]! : null;
  },
  // Read and write happen without yielding, which is enough for a single local process.
  async update(kind, id, change) {
    const db = load();
    const table: Record<string, Versioned<Docs[typeof kind]>> = db[kind];
    if (!Object.hasOwn(table, id)) return null;
    const current = table[id]!;
    const next = { ...change(structuredClone(current)), rev: (current.rev ?? 0) + 1 };
    table[id] = next;
    save(db);
    return next;
  },
  async put(kind, doc) {
    const db = load();
    const table: Record<string, Docs[typeof kind]> = db[kind];
    table[doc.id] = doc;
    save(db);
  },
  async find(kind, field, value, createdAfter) {
    return Object.values(load()[kind]).filter((d) => matches(d, field, value, createdAfter));
  },
};

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}
