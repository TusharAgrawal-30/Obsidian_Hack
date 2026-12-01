import { useEffect, useRef, useState } from 'react';
import { api, ApiError, clock, errorCode, retryable, type Session } from '../api.ts';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';

const MIME_TYPES = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
// 640x480 at about 1 Mbps keeps a three-minute take near 23 MB, under the 50 MB upload limit.
const VIDEO_BITS = 1_000_000;
// Pieces go to the server as they are recorded; the server's arrival times show the take was live.
const PIECE_MS = 2000;
// After the instruction appears, the worker has this long to do it before Stop unlocks.
const AFTER_CHALLENGE_MS = 8000;
// If the instruction has not arrived by now the connection is broken, and Stop unlocks anyway.
const CHALLENGE_GIVE_UP_MS = 60_000;
const PIECE_ATTEMPTS = 8;

const ERROR_TEXT: Record<string, string> = {
  code_expired: 'The code has expired. Open a new session.',
  code_used: 'This code has already been used. Open a new session.',
  not_a_video: 'That file is not a supported video (MP4, WebM or MOV).',
  unreadable_video: 'That file could not be read as a video. Record again, or choose a different file.',
  too_large: 'The video is over 50 MB. Record again in the app, or trim the file.',
  too_long: 'The recording took too long to upload. Open a new session.',
  already_recording: 'A recording already started for this code.',
  no_photo: "The assessor has to take the worker's photo first.",
  processing: 'The video is still being checked. Wait a minute, then try again.',
  upload_failed: 'The upload did not finish. Check the connection and try again.',
  missing_piece: 'Part of the recording did not arrive. Open a new session and record again.',
  no_upload: 'No video reached the server. Open a new session and record again.',
  offline: 'No connection. Check the network, then try again.',
};

function uploadError(err: unknown): string {
  const code = errorCode(err);
  if (code === 'duplicate' && err instanceof ApiError) {
    const { earlier } = err.body as { earlier?: { workerName: string; batch: string; createdAt: number } };
    if (earlier) {
      const batch = earlier.batch ? `, batch ${earlier.batch}` : '';
      const when = new Date(earlier.createdAt).toLocaleString();
      return `This exact file was already submitted for ${earlier.workerName}${batch}, on ${when}. Record a new video.`;
    }
  }
  return ERROR_TEXT[code] ?? 'Something went wrong. Check the connection and try again.';
}

async function sendPiece(sessionId: string, index: number, piece: Blob): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await api.chunk(sessionId, index, piece);
      return;
    } catch (err) {
      // The piece arrived but the reply was lost.
      if (err instanceof ApiError && err.body.error === 'wrong_piece' && err.body.expected === index + 1) return;
      if (!retryable(err) || attempt === PIECE_ATTEMPTS) throw err;
      await new Promise((r) => setTimeout(r, Math.min(800 * attempt, 5000)));
    }
  }
}

function PhotoStep({ session, onDone }: { session: Session; onDone: () => void }) {
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);

  useEffect(() => () => camera?.getTracks().forEach((t) => t.stop()), [camera]);
  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera;
  }, [camera]);

  if (!session.isAssessor) {
    return (
      <div className="capture">
        <p className="lede">The assessor takes the worker's photo first, signed in on their own phone. Then reload this page.</p>
        <button className="primary" onClick={onDone}>
          Reload
        </button>
      </div>
    );
  }

  async function openCamera() {
    setError(null);
    try {
      setCamera(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 640 } } }));
    } catch {
      setError('The camera is blocked. Allow it in the browser.');
    }
  }

  function take() {
    const v = preview.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    setBusy(true);
    setError(null);
    canvas.toBlob(
      async (jpeg) => {
        try {
          if (!jpeg) throw new Error('no photo');
          await api.photo(session.id, jpeg);
          camera?.getTracks().forEach((t) => t.stop());
          setCamera(null);
          onDone();
        } catch (err) {
          setError(uploadError(err));
          setBusy(false);
        }
      },
      'image/jpeg',
      0.9,
    );
  }

  return (
    <div className="capture">
      <h2>First, the worker's photo</h2>
      <p>Check the worker's photo ID in person, then take a clear photo of their face, straight on, in good light.</p>
      <div className="viewfinder">{camera ? <video ref={preview} autoPlay muted playsInline /> : <p>Camera off</p>}</div>
      <div className="capture-actions">
        {camera ? (
          <button className="primary" onClick={take} disabled={busy}>
            Take photo
          </button>
        ) : (
          <button className="primary" onClick={openCamera}>
            Turn on camera
          </button>
        )}
        <small>The photo stays in the private record for the assessor's organisation. It is never shown on the card.</small>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function FilePick({ label, onFile }: { label: string; onFile: (file: File) => void }) {
  return (
    <label className="file-pick">
      {label}
      <input
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so that choosing the same file again still counts.
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

export function RecordPage({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loadProblem, setLoadProblem] = useState<'missing' | 'unreachable' | null>(null);
  const [now, setNow] = useState(Date.now());
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [starting, setStarting] = useState(false);
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [challenge, setChallenge] = useState<{ text: string; shownAt: number } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const sent = useRef<Promise<void>>(Promise.resolve());
  const nextPiece = useRef(0);
  const wakeLock = useRef<WakeLockSentinel | null>(null);

  function load() {
    setLoadProblem(null);
    api.session(sessionId).then(setSession, (err) => setLoadProblem(errorCode(err) === 'not_found' ? 'missing' : 'unreachable'));
  }

  useEffect(() => {
    load();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sessionId]);

  useEffect(() => () => camera?.getTracks().forEach((t) => t.stop()), [camera]);

  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera;
  }, [camera]);

  // Leaving the page mid-take or mid-upload loses the recording, so the browser asks first.
  const busy = recordingSince !== null || status !== null;
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [busy]);

  // Leaving by an in-app link stops the recorder, which submits what was recorded.
  useEffect(
    () => () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
    },
    [],
  );

  useEffect(() => {
    if (!recordingSince || challenge) return;
    api.challenge(sessionId).then(
      ({ text }) => {
        if (!text) return;
        setChallenge((shown) => shown ?? { text, shownAt: Date.now() });
        navigator.vibrate?.(400);
      },
      () => {},
    );
  }, [now, recordingSince, challenge, sessionId]);

  async function openCamera() {
    setError(null);
    try {
      setCamera(
        await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: true,
        }),
      );
    } catch {
      setError('The camera or microphone is blocked. Allow both in the browser, or upload a file instead.');
    }
  }

  async function finish(work: () => Promise<{ assessmentId: string }>) {
    setStatus('Uploading and checking the video. Keep this page open.');
    setError(null);
    try {
      const { assessmentId } = await work();
      go(`/a/${assessmentId}`);
    } catch (err) {
      setStatus(null);
      setError(uploadError(err));
      load();
    }
  }

  function uploadFile(file: File) {
    if (session && file.size > session.maxBytes) {
      setError(uploadError(new ApiError(413, { error: 'too_large' })));
      return;
    }
    finish(() => api.uploadFile(sessionId, file));
  }

  async function start() {
    if (!camera) return;
    setStarting(true);
    setError(null);
    try {
      const mimeType = MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(camera, { videoBitsPerSecond: VIDEO_BITS, ...(mimeType && { mimeType }) });
      await api.startRecording(sessionId, mimeType ?? (rec.mimeType || 'video/webm'));
      rec.ondataavailable = (e) => {
        if (e.data.size === 0) return;
        const index = nextPiece.current++;
        sent.current = sent.current.then(() => sendPiece(sessionId, index, e.data));
        sent.current.catch(() => {
          if (rec.state === 'recording') rec.stop();
        });
      };
      rec.onstop = () => {
        camera.getTracks().forEach((t) => t.stop());
        setCamera(null);
        setRecordingSince(null);
        wakeLock.current?.release().catch(() => {});
        finish(() => sent.current.then(() => api.process(sessionId)));
      };
      rec.start(PIECE_MS);
      recorder.current = rec;
      setRecordingSince(Date.now());
      // A phone that locks its screen stops recording. Not every browser offers this.
      navigator.wakeLock?.request('screen').then(
        (lock) => (wakeLock.current = lock),
        () => {},
      );
    } catch (err) {
      setError(err instanceof ApiError ? uploadError(err) : 'This browser could not start the recording. Upload a file instead.');
      load();
    } finally {
      setStarting(false);
    }
  }

  function stop() {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }

  useEffect(() => {
    if (session && recordingSince && now - recordingSince >= session.maxSeconds * 1000) stop();
  }, [now, recordingSince, session]);

  if (loadProblem === 'missing') return <p className="page-note">Session not found.</p>;
  if (!session) {
    return loadProblem ? <Problem message="Could not reach the server." action="Try again" onAction={load} /> : <p className="page-note">Loading</p>;
  }

  const secondsLeft = Math.max(0, Math.round((session.expiresAt - now) / 1000));
  const open = session.state === 'open' && secondsLeft > 0;
  const interrupted = session.state === 'started' && !busy && !starting;
  const canStop =
    recordingSince !== null &&
    (challenge ? now - challenge.shownAt >= AFTER_CHALLENGE_MS : now - recordingSince >= CHALLENGE_GIVE_UP_MS);

  function actions(s: Session) {
    if (status) return <p className="status">{status}</p>;
    if (recordingSince) {
      return (
        <div className="capture-actions">
          <button className="primary stop" onClick={stop} disabled={!canStop}>
            Stop and submit
          </button>
          {!canStop && <small>Stop unlocks after the on-screen instruction is done.</small>}
        </div>
      );
    }
    if (open) {
      return (
        <div className="capture-actions">
          {camera ? (
            <button className="primary" onClick={start} disabled={starting}>
              Start recording
            </button>
          ) : (
            <button className="primary" onClick={openCamera}>
              Turn on camera
            </button>
          )}
          <FilePick label="Upload a file instead" onFile={uploadFile} />
          <small>Uploaded files are marked on the card as not recorded live.</small>
        </div>
      );
    }
    if (starting) return <p className="status">Starting</p>;
    if (interrupted && s.pieces === null) {
      return (
        <div className="capture-actions">
          <p>The upload did not finish.</p>
          <FilePick label="Choose the video file again" onFile={uploadFile} />
        </div>
      );
    }
    if (interrupted && s.pieces) {
      return (
        <div className="capture-actions">
          <p>The recording was interrupted. The part that reached the server can still be submitted.</p>
          <button className="primary" onClick={() => finish(() => api.process(sessionId))}>
            Submit what was recorded
          </button>
          <small>To record the whole task again, open a new session.</small>
        </div>
      );
    }
    if (s.assessmentId) {
      return (
        <div className="capture-actions">
          <p>This video has been submitted.</p>
          <button className="primary" onClick={() => go(`/a/${s.assessmentId}`)}>
            Open the review
          </button>
        </div>
      );
    }
    return <p className="error">This code can no longer be used. Open a new session.</p>;
  }

  return (
    <section className="sheet record">
      <div className="record-head">
        <div>
          <h1>{session.workerName}</h1>
          <p className="meta">
            Batch {session.batch}
            <br />
            {session.rubric.trade}: {session.rubric.task}
          </p>
        </div>
        <div className={`code-stamp${open || recordingSince ? '' : ' spent'}`}>
          <span className="code-label">Code</span>
          <span className="code-digits">{session.code}</span>
          <span className="code-expiry">
            {open ? `valid for ${clock(secondsLeft)}` : session.state === 'used' ? 'used' : session.state === 'started' ? 'in use' : 'expired'}
          </span>
        </div>
      </div>

      <div className="record-grid">
        <div>
          <h2>Before you press record</h2>
          <ol className="instructions">
            <li>Write the code on paper.</li>
            <li>Start recording. Hold the paper to the camera and say the code out loud.</li>
            <li>Do the whole task in one take. Do not stop the recording.</li>
            <li>Keep other people out of the camera's view.</li>
            <li>Partway through, an instruction appears on screen. Do it on camera straight away.</li>
            <li>Hold each test result still in front of the camera for five seconds.</li>
            <li>Recording stops by itself at three minutes.</li>
          </ol>
          <p className="setup-note">{session.rubric.setup}</p>
          <h2>What the witness will look for</h2>
          <ul className="steps-preview">
            {session.rubric.steps.map((s) => (
              <li key={s.id}>
                {s.label}
                {s.critical && <span className="tag">must pass</span>}
              </li>
            ))}
          </ul>
        </div>

        {open && !session.hasPhoto ? (
          <PhotoStep session={session} onDone={load} />
        ) : (
          <div className="capture">
            <div className="viewfinder">
              {camera ? <video ref={preview} autoPlay muted playsInline /> : <p>Camera off</p>}
              {recordingSince && <span className="rec">Recording {clock(Math.max(0, Math.round((now - recordingSince) / 1000)))}</span>}
              {recordingSince && challenge && (
                <p className="challenge" role="alert">
                  Now: {challenge.text}
                </p>
              )}
            </div>
            {actions(session)}
            {error && <p className="error">{error}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
