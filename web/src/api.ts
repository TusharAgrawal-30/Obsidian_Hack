export type Step = { id: string; label: string; critical: boolean; physicalTest: boolean };
export type Rubric = { id: string; trade: string; task: string; setup: string; steps: Step[] };
export type Mark = 'done' | 'not_done' | 'cant_tell';
export type StepMark = { mark: Mark; at: number | null };
export type CodeCheck = 'heard' | 'not_heard' | 'not_checked';
export type Outcome = 'pass' | 'not_passed' | 'retake';
export type Blocker = 'reused_video' | 'code_not_heard';

export type Setup = {
  rubrics: Rubric[];
  witnesses: { id: string; name: string; role: string }[];
  speechCheck: boolean;
};

export type Session = {
  id: string;
  code: string;
  state: 'open' | 'expired' | 'used';
  expiresAt: number;
  workerName: string;
  batch: string;
  rubric: Rubric;
};

export type Assessment = {
  id: string;
  workerName: string;
  batch: string;
  code: string;
  source: 'camera' | 'file';
  codeCheck: CodeCheck;
  heard: string | null;
  reusedFrom: { assessmentId: string; workerName: string; batch: string; ratio: number } | null;
  createdAt: number;
  frames: string[];
  video: string | null;
  rubric: Rubric;
  witness: { name: string; role: string } | null;
  review: { marks: Record<string, StepMark>; outcome: Outcome; reviewedAt: number } | null;
  credentialId: string | null;
  blockers: Blocker[];
};

export type Card = {
  status: 'valid' | 'invalid_signature';
  keyFingerprint: string;
  frames: string[];
  video: string | null;
  card: {
    id: string;
    worker: string;
    trade: string;
    task: string;
    batch: string;
    outcome: 'pass';
    steps: { id: string; label: string; mark: Mark; at: number | null }[];
    codeCheck: CodeCheck;
    source: 'camera' | 'file';
    witness: { name: string; role: string };
    issuedAt: string;
  };
};

export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error ?? status));
    this.status = status;
    this.body = body;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  setup: () => call<Setup>('/setup'),
  createSession: (body: { workerName: string; batch: string; rubricId: string; witnessId: string; consent: boolean }) =>
    call<{ id: string }>('/sessions', json(body)),
  session: (id: string) => call<Session>(`/sessions/${id}`),
  uploadVideo: (id: string, video: Blob, source: 'camera' | 'file') =>
    call<{ assessmentId: string }>(`/sessions/${id}/video?source=${source}`, {
      method: 'POST',
      headers: { 'content-type': video.type.split(';')[0] || 'application/octet-stream' },
      body: video,
    }),
  assessment: (id: string) => call<Assessment>(`/assessments/${id}`),
  review: (id: string, pin: string, marks: Record<string, StepMark>) =>
    call<{ outcome: Outcome; blockers: Blocker[]; credentialId: string | null }>(`/assessments/${id}/review`, json({ pin, marks })),
  card: (id: string) => call<Card>(`/credentials/${id}`),
};

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
