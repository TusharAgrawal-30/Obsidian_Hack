export type Step = { id: string; label: string; critical: boolean; physicalTest: boolean };
export type Hindi = { trade: string; task: string; setup: string; steps: Record<string, string> };
export type Rubric = { id: string; trade: string; task: string; setup: string; draft: boolean; steps: Step[]; hi: Hindi };
export type Mark = 'done' | 'not_done' | 'cant_tell';
export type StepMark = { mark: Mark; at: number | null };
export type CodeCheck = 'heard' | 'not_heard' | 'not_checked';
export type Outcome = 'pass' | 'not_passed' | 'retake';
export type Blocker = 'reused_video' | 'code_not_heard' | 'person_not_confirmed';

export type IdType = 'aadhaar' | 'voter_id' | 'driving_licence' | 'pan' | 'ration_card' | 'other' | 'none';
export type Setup = { rubrics: Rubric[]; speechCheck: boolean; hosted: boolean; idTypes: IdType[] };

export const ID_LABEL: Record<IdType, string> = {
  aadhaar: 'Aadhaar card',
  voter_id: 'Voter ID',
  driving_licence: 'Driving licence',
  pan: 'PAN card',
  ration_card: 'Ration card',
  other: 'Other photo ID',
  none: 'No ID seen',
};

export type LiveProblem = 'no_chunks' | 'faster_than_real_time' | 'challenge_not_shown';
export type LiveCheck = { status: 'live' | 'not_live' | 'file'; problems: LiveProblem[]; challenge: string | null; challengeAtS: number | null };
export type FaceResult = 'match' | 'unsure' | 'no_match' | 'no_face';
export type FaceScores = { startVsPhoto: number | null; endVsPhoto: number | null; startVsEnd: number | null };
export type SamePerson = 'yes' | 'no' | 'cant_tell';
export type FaceCheck = {
  result: FaceResult;
  scores: FaceScores;
  samePerson: SamePerson | null;
  note: string | null;
  lookalikes: { workerName: string; batch: string; score: number }[];
};

export type Me = {
  member: { id: string; name: string; role: string; email: string };
  org: { id: string; name: string; kind: 'agency' | 'employer'; credits: number | null; agencyName: string | null };
};

export type AssessmentRow = {
  id: string;
  workerName: string;
  batch: string;
  createdAt: number;
  outcome: Outcome | null;
  credentialId: string | null;
  deleted: boolean;
};

export type CardState = 'valid' | 'revoked' | 'invalid_signature' | 'deleted';
export type RequestStatus = 'open' | 'in_progress' | 'done' | 'cancelled';

export type Rating = 'good' | 'poor';
export type Feedback = {
  good: number;
  poor: number;
  flagged: boolean;
  reports: { job: string; rating: Rating; reason: string; at: number }[];
  review: { note: string; at: number } | null;
};

export type RequestRow = {
  id: string;
  workerName: string;
  phone: string | null;
  rubricId: string;
  note: string;
  status: RequestStatus;
  employerName: string;
  createdAt: number;
  credentialId: string | null;
  card: CardState | null;
  feedback: Feedback | null;
};

type UploadTarget = { url: string; method: 'PUT'; headers: Record<string, string> };

export type Session = {
  id: string;
  code: string;
  state: 'open' | 'started' | 'expired' | 'used';
  expiresAt: number;
  workerName: string;
  batch: string;
  rubric: Rubric;
  maxBytes: number;
  maxSeconds: number;
  hasPhoto: boolean;
  isAssessor: boolean;
  // Pieces the server holds for a live recording; null when none was started.
  pieces: number | null;
  assessmentId: string | null;
};

export type Assessment = {
  id: string;
  workerName: string;
  batch: string;
  code: string;
  source: 'camera' | 'file';
  live: LiveCheck;
  idSeen: IdType;
  codeCheck: CodeCheck;
  heard: string | null;
  reusedFrom: { assessmentId: string; workerName: string; batch: string; ratio: number } | null;
  createdAt: number;
  frames: string[];
  faceStart: string[];
  faceEnd: string[];
  photo: string | null;
  video: string | null;
  face: FaceCheck | null;
  rubric: Rubric;
  witness: { name: string; role: string } | null;
  canSign: boolean;
  review: { marks: Record<string, StepMark>; outcome: Outcome; reviewedAt: number } | null;
  credentialId: string | null;
  links: { card: string; remove: string } | null;
  blockers: Blocker[];
};

export type SignedCard = {
  status: 'valid' | 'revoked' | 'invalid_signature';
  jobs: { good: number; poor: number; underReview: boolean };
  hi: Hindi | null;
  revoked: { at: number; reason: string } | null;
  issuerOrgId: string;
  keyFingerprint: string;
  evidence: Record<string, string>;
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
    live?: 'live' | 'not_live' | 'file';
    challenge?: { text: string; at: number } | null;
    face?: 'witness_confirmed';
    idSeen?: IdType;
    witness: { name: string; role: string };
    draftRubric?: true;
    issuedAt: string;
  };
};

export type Card = SignedCard | { status: 'deleted'; deletedAt: number | null; issuerOrgId: string };

export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error ?? status));
    this.status = status;
    this.body = body;
  }
}

// Status 0 stands for a request that never got a reply.
async function send(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiError(0, { error: 'offline' });
  }
}

export function errorCode(err: unknown): string {
  return err instanceof ApiError ? String(err.body.error ?? err.status) : '';
}

// Worth trying again unchanged: no reply, or the server's own fault.
export function retryable(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 0 || err.status >= 500);
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(`/api${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const raw = (body: Blob, type: string): RequestInit => ({ method: 'PUT', headers: { 'content-type': type }, body });

export type ChallengeMark = { mark: Mark; at: number | null };

export const api = {
  setup: () => call<Setup>('/setup'),
  me: () => call<Me>('/me'),
  login: (email: string, password: string) => call<{ ok: true }>('/login', json({ email, password })),
  logout: () => call<{ ok: true }>('/logout', json({})),
  createSession: (body: { workerName: string; batch: string; rubricId: string; consent: boolean; idSeen: IdType; requestId: string | null }) =>
    call<{ id: string }>('/sessions', json(body)),
  session: (id: string) => call<Session>(`/sessions/${id}`),
  photo: (id: string, jpeg: Blob) => call<void>(`/sessions/${id}/photo`, raw(jpeg, 'image/jpeg')),
  startRecording: (id: string, contentType: string) => call<{ ok: true }>(`/sessions/${id}/recording`, json({ contentType })),
  chunk: (id: string, index: number, piece: Blob) => call<void>(`/sessions/${id}/chunks/${index}`, raw(piece, 'application/octet-stream')),
  challenge: (id: string) => call<{ text: string | null; hi: string | null }>(`/sessions/${id}/challenge`),
  process: (id: string) => call<{ assessmentId: string }>(`/sessions/${id}/process`, json({})),
  async uploadFile(id: string, video: Blob) {
    const contentType = video.type.split(';')[0] || 'application/octet-stream';
    const target = await call<UploadTarget>(`/sessions/${id}/upload`, json({ contentType, size: video.size }));
    const put = await send(target.url, { method: target.method, headers: target.headers, body: video });
    if (!put.ok) throw new ApiError(put.status, { error: 'upload_failed' });
    return api.process(id);
  },
  assessments: () => call<AssessmentRow[]>('/assessments'),
  assessment: (id: string) => call<Assessment>(`/assessments/${id}`),
  face: (id: string, scores: FaceScores, embedding: number[] | null) =>
    call<FaceCheck>(`/assessments/${id}/face`, json({ scores, embedding })),
  publicFrame: (id: string, stepId: string, jpeg: Blob) => call<void>(`/assessments/${id}/public/${stepId}`, raw(jpeg, 'image/jpeg')),
  review: (id: string, body: { marks: Record<string, StepMark>; challenge: ChallengeMark | null; samePerson: SamePerson | null; faceNote: string | null; publicSteps: string[] }) =>
    call<{ outcome: Outcome; blockers: Blocker[]; credentialId: string | null }>(`/assessments/${id}/review`, json(body)),
  card: (id: string) => call<Card>(`/credentials/${id}`),
  revoke: (id: string, reason: string) => call<{ ok: true }>(`/credentials/${id}/revoke`, json({ reason })),
  deleteData: (id: string, key: string) => call<{ ok: true }>(`/credentials/${id}/delete`, json({ key })),
  requests: () => call<RequestRow[]>('/requests'),
  createRequest: (body: { workerName: string; phone: string; rubricId: string; note: string }) =>
    call<{ id: string }>('/requests', json(body)),
  cancelRequest: (id: string) => call<{ ok: true }>(`/requests/${id}/cancel`, json({})),
  reportJob: (requestId: string, body: { job: string; rating: Rating; reason: string }) =>
    call<{ flagged: boolean }>(`/requests/${requestId}/feedback`, json(body)),
  keepCard: (id: string, note: string) => call<{ ok: true }>(`/credentials/${id}/feedback/keep`, json({ note })),
  keys: () => call<{ algorithm: string; fingerprint: string; publicKeyPem: string }>('/keys'),
};

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
