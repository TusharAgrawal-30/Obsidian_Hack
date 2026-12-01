import { useEffect, useRef, useState } from 'react';
import { api, ApiError, clock, type Session } from '../api.ts';
import { go } from '../nav.ts';

const MIME_TYPES = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

function uploadError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Upload failed. Check the connection and try again.';
  const { error, earlier } = err.body as { error: string; earlier?: { workerName: string; batch: string; createdAt: number } };
  if (error === 'duplicate' && earlier) {
    const when = new Date(earlier.createdAt).toLocaleString();
    return `This exact file was already submitted for ${earlier.workerName}, batch ${earlier.batch}, on ${when}. Record a new video.`;
  }
  if (error === 'code_expired') return 'The code has expired. Open a new session.';
  if (error === 'code_used') return 'This code has already been used. Open a new session.';
  if (error === 'not_a_video') return 'That file is not a supported video (MP4, WebM or MOV).';
  if (error === 'too_large') return 'The video is too large. Keep it under three minutes.';
  return `Upload failed (${error}).`;
}

export function RecordPage({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    api.session(sessionId).then(setSession, () => setLoadError('Session not found.'));
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sessionId]);

  useEffect(() => () => camera?.getTracks().forEach((t) => t.stop()), [camera]);

  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera;
  }, [camera]);

  async function openCamera() {
    setError(null);
    try {
      setCamera(
        await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 } },
          audio: true,
        }),
      );
    } catch {
      setError('The camera or microphone is blocked. Allow both in the browser, or upload a file instead.');
    }
  }

  async function submit(video: Blob, source: 'camera' | 'file') {
    setStatus('Uploading and checking the video. This takes a few seconds.');
    setError(null);
    try {
      const { assessmentId } = await api.uploadVideo(sessionId, video, source);
      go(`/a/${assessmentId}`);
    } catch (err) {
      setStatus(null);
      setError(uploadError(err));
    }
  }

  function start() {
    if (!camera) return;
    const mimeType = MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(camera, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      camera.getTracks().forEach((t) => t.stop());
      setCamera(null);
      submit(new Blob(chunks, { type: rec.mimeType }), 'camera');
    };
    rec.start(1000);
    recorder.current = rec;
    setRecordingSince(Date.now());
  }

  function stop() {
    recorder.current?.stop();
    setRecordingSince(null);
  }

  if (!session) return <p className="page-note">{loadError ?? 'Loading'}</p>;

  const secondsLeft = Math.max(0, Math.round((session.expiresAt - now) / 1000));
  const open = session.state === 'open' && secondsLeft > 0;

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
        <div className={`code-stamp${open ? '' : ' spent'}`}>
          <span className="code-label">Code</span>
          <span className="code-digits">{session.code}</span>
          <span className="code-expiry">{open ? `valid for ${clock(secondsLeft)}` : session.state === 'used' ? 'used' : 'expired'}</span>
        </div>
      </div>

      <div className="record-grid">
        <div>
          <h2>Before you press record</h2>
          <ol className="instructions">
            <li>Write the code on paper.</li>
            <li>Start recording. Hold the paper to the camera and say the code out loud.</li>
            <li>Do the whole task in one take. Do not stop the recording.</li>
            <li>Hold each test result still in front of the camera for five seconds.</li>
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

        <div className="capture">
          <div className="viewfinder">
            {camera ? (
              <video ref={preview} autoPlay muted playsInline />
            ) : (
              <p>Camera off</p>
            )}
            {recordingSince && <span className="rec">Recording {clock(Math.round((now - recordingSince) / 1000))}</span>}
          </div>
          {status ? (
            <p className="status">{status}</p>
          ) : open ? (
            <div className="capture-actions">
              {!camera && (
                <button className="primary" onClick={openCamera}>
                  Turn on camera
                </button>
              )}
              {camera && !recordingSince && (
                <button className="primary" onClick={start}>
                  Start recording
                </button>
              )}
              {recordingSince && (
                <button className="primary stop" onClick={stop}>
                  Stop and submit
                </button>
              )}
              <label className="file-pick">
                Upload a file instead
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  onChange={(e) => e.target.files?.[0] && submit(e.target.files[0], 'file')}
                />
              </label>
              <small>Uploaded files are marked on the card as not recorded live.</small>
            </div>
          ) : (
            <p className="error">This code can no longer be used. Open a new session.</p>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    </section>
  );
}
