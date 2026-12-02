import { useEffect, useRef, useState } from 'react';
import { api, ApiError, clock, errorCode, retryable, type Session } from '../api.ts';
import { useText, type TextKey } from '../i18n.ts';
import { LangSwitch } from '../LangSwitch.tsx';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';
import { hush, Listen, clipPath, speak, useClips, useMute } from '../voice.tsx';
import { attention, dealDigits, useGSAP } from '../motion.ts';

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

const ERROR_KEY: Record<string, TextKey> = {
  code_expired: 'err_code_expired',
  code_used: 'err_code_used',
  not_a_video: 'err_not_a_video',
  unreadable_video: 'err_unreadable_video',
  too_large: 'err_too_large',
  too_long: 'err_too_long',
  already_recording: 'err_already_recording',
  no_photo: 'err_no_photo',
  processing: 'err_processing',
  upload_failed: 'err_upload_failed',
  missing_piece: 'err_missing_piece',
  no_upload: 'err_no_upload',
  offline: 'err_offline',
};

type T = ReturnType<typeof useText>['t'];

function uploadError(err: unknown, t: T): string {
  const code = errorCode(err);
  if (code === 'duplicate' && err instanceof ApiError) {
    const { earlier } = err.body as { earlier?: { workerName: string; batch: string; createdAt: number } };
    if (earlier) {
      const when = new Date(earlier.createdAt).toLocaleString();
      if (!earlier.workerName) return t('duplicate_unnamed', { when });
      const batch = earlier.batch ? t('duplicate_batch', { batch: earlier.batch }) : '';
      return t('duplicate_named', { name: earlier.workerName, batch, when });
    }
  }
  return t(ERROR_KEY[code] ?? 'err_other');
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

const PROMPTS = ['step_1', 'step_2', 'step_3', 'step_4', 'step_5', 'step_6', 'step_7'] as const;
const STAGES = ['stage_photo', 'stage_camera', 'stage_record', 'stage_submit'] as const;

function PhotoStep({ session, onDone, t }: { session: Session; onDone: () => void; t: T }) {
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);

  useEffect(() => () => camera?.getTracks().forEach((track) => track.stop()), [camera]);
  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera;
  }, [camera]);

  if (!session.isAssessor) {
    return (
      <div className="capture">
        <p className="lede">{t('photo_wait')}</p>
        <button className="primary" onClick={onDone}>
          {t('reload')}
        </button>
      </div>
    );
  }

  async function openCamera() {
    setError(null);
    try {
      setCamera(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 640 } } }));
    } catch {
      setError(t('camera_blocked'));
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
          camera?.getTracks().forEach((track) => track.stop());
          setCamera(null);
          onDone();
        } catch (err) {
          setError(uploadError(err, t));
          setBusy(false);
        }
      },
      'image/jpeg',
      0.9,
    );
  }

  return (
    <div className="capture">
      <h2>{t('photo_title')}</h2>
      <p>{t('photo_how')}</p>
      <div className="viewfinder">{camera ? <video ref={preview} autoPlay muted playsInline /> : <p>{t('camera_off')}</p>}</div>
      <div className="capture-actions">
        {camera ? (
          <button className="primary" onClick={take} disabled={busy}>
            {t('take_photo')}
          </button>
        ) : (
          <button className="primary" onClick={openCamera}>
            {t('turn_on_camera')}
          </button>
        )}
        <small>{t('photo_private')}</small>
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
  const { lang, setLang, t } = useText();
  const clips = useClips();
  const [session, setSession] = useState<Session | null>(null);
  const [loadProblem, setLoadProblem] = useState<'missing' | 'unreachable' | null>(null);
  const [now, setNow] = useState(Date.now());
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [starting, setStarting] = useState(false);
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [challenge, setChallenge] = useState<{ text: string; hi: string | null; shownAt: number } | null>(null);
  const [status, setStatus] = useState<TextKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const sent = useRef<Promise<void>>(Promise.resolve());
  const nextPiece = useRef(0);
  const wakeLock = useRef<WakeLockSentinel | null>(null);
  const [muted, toggleMute] = useMute();
  const [reading, setReading] = useState<number | null>(null);
  const page = useRef<HTMLElement>(null);

  const readAll = () => speak(clips, lang, PROMPTS.map((key) => t(key)), setReading);
  const challengeText = challenge ? (lang === 'hi' && challenge.hi ? challenge.hi : challenge.text) : null;

  useEffect(() => hush, [lang]);

  // The random instruction is spoken the moment it appears. Nothing else plays during a take, so the spoken code stays clear.
  useEffect(() => {
    if (challengeText && !muted) speak(clips, lang, [challengeText]);
  }, [challengeText]);

  useGSAP(() => dealDigits([...(page.current?.querySelectorAll('.digit') ?? [])]), { dependencies: [session?.code], scope: page });
  useGSAP(() => attention(page.current?.querySelector('.challenge')), { dependencies: [challengeText], scope: page });

  function load() {
    setLoadProblem(null);
    api.session(sessionId).then(setSession, (err) => setLoadProblem(errorCode(err) === 'not_found' ? 'missing' : 'unreachable'));
  }

  useEffect(() => {
    load();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sessionId]);

  useEffect(() => () => camera?.getTracks().forEach((track) => track.stop()), [camera]);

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
      ({ text, hi }) => {
        if (!text) return;
        setChallenge((shown) => shown ?? { text, hi, shownAt: Date.now() });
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
      if (!muted) readAll();
    } catch {
      setError(t('camera_mic_blocked'));
    }
  }

  async function finish(work: () => Promise<{ assessmentId: string }>) {
    setStatus('uploading');
    setError(null);
    try {
      const { assessmentId } = await work();
      go(`/a/${assessmentId}`);
    } catch (err) {
      setStatus(null);
      setError(uploadError(err, t));
      load();
    }
  }

  function uploadFile(file: File) {
    if (session && file.size > session.maxBytes) {
      setError(uploadError(new ApiError(413, { error: 'too_large' }), t));
      return;
    }
    finish(() => api.uploadFile(sessionId, file));
  }

  async function start() {
    if (!camera) return;
    hush();
    setStarting(true);
    setError(null);
    try {
      const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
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
        camera.getTracks().forEach((track) => track.stop());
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
      setError(err instanceof ApiError ? uploadError(err, t) : t('recorder_failed'));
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

  if (loadProblem === 'missing') return <p className="page-note">{t('session_missing')}</p>;
  if (!session) {
    return loadProblem ? <Problem message={t('unreachable')} action={t('try_again')} onAction={load} /> : <p className="page-note">{t('loading')}</p>;
  }

  const rubric = session.rubric;
  const hindi = lang === 'hi';
  const secondsLeft = Math.max(0, Math.round((session.expiresAt - now) / 1000));
  const open = session.state === 'open' && secondsLeft > 0;
  const interrupted = session.state === 'started' && !busy && !starting;
  const canStop =
    recordingSince !== null &&
    (challenge ? now - challenge.shownAt >= AFTER_CHALLENGE_MS : now - recordingSince >= CHALLENGE_GIVE_UP_MS);

  function actions(s: Session) {
    if (status) return <p className="status">{t(status)}</p>;
    if (recordingSince) {
      return (
        <div className="capture-actions">
          <button className="primary stop" onClick={stop} disabled={!canStop}>
            {t('stop_submit')}
          </button>
          {!canStop && <small>{t('stop_unlocks')}</small>}
        </div>
      );
    }
    if (open) {
      return (
        <div className="capture-actions">
          {camera ? (
            <button className="primary" onClick={start} disabled={starting}>
              {t('start_recording')}
            </button>
          ) : (
            <button className="primary" onClick={openCamera}>
              {t('turn_on_camera')}
            </button>
          )}
          <FilePick label={t('upload_instead')} onFile={uploadFile} />
          <small>{t('upload_note')}</small>
        </div>
      );
    }
    if (starting) return <p className="status">{t('starting')}</p>;
    if (interrupted && s.pieces === null) {
      return (
        <div className="capture-actions">
          <p>{t('upload_unfinished')}</p>
          <FilePick label={t('choose_again')} onFile={uploadFile} />
        </div>
      );
    }
    if (interrupted && s.pieces) {
      return (
        <div className="capture-actions">
          <p>{t('interrupted')}</p>
          <button className="primary" onClick={() => finish(() => api.process(sessionId))}>
            {t('submit_recorded')}
          </button>
          <small>{t('record_again_note')}</small>
        </div>
      );
    }
    if (s.assessmentId) {
      return (
        <div className="capture-actions">
          <p>{t('submitted')}</p>
          <button className="primary" onClick={() => go(`/a/${s.assessmentId}`)}>
            {t('open_review')}
          </button>
        </div>
      );
    }
    return <p className="error">{t('code_dead')}</p>;
  }

  const codeState = open
    ? t('code_valid_for', { time: clock(secondsLeft) })
    : t(session.state === 'used' ? 'code_used' : session.state === 'started' ? 'code_in_use' : 'code_expired');

  const stage = !session.hasPhoto && open ? 0 : status || session.assessmentId ? 3 : recordingSince ? 2 : 1;

  return (
    <section className="sheet record" ref={page}>
      <LangSwitch lang={lang} onChange={setLang} note={t('lang_note')} />
      <ol className="stages">
        {STAGES.map((key, i) => (
          <li key={key} className={i < stage ? 'passed' : i === stage ? 'current' : ''} aria-current={i === stage ? 'step' : undefined}>
            {t(key)}
          </li>
        ))}
      </ol>
      <div className="record-head">
        <div>
          <h1>{session.workerName}</h1>
          <p className="meta">
            {t('batch', { batch: session.batch })}
            <br />
            {hindi ? `${rubric.hi.trade}: ${rubric.hi.task}` : `${rubric.trade}: ${rubric.task}`}
          </p>
        </div>
        <div className={`code-stamp${open || recordingSince ? '' : ' spent'}`}>
          <span className="code-label">{t('code')}</span>
          <span className="code-digits" aria-label={session.code}>
            {[...session.code].map((digit, i) => (
              <span key={i} className="digit" aria-hidden="true">
                {digit}
              </span>
            ))}
          </span>
          <span className="code-expiry">{codeState}</span>
        </div>
      </div>

      <div className="record-grid">
        <div>
          <h2>{t('before_record')}</h2>
          <div className="button-row">
            <button type="button" className="secondary" disabled={recordingSince !== null} onClick={readAll}>
              {t('voice_read_all')}
            </button>
            <button type="button" className="secondary" aria-pressed={muted} onClick={toggleMute}>
              {t(muted ? 'voice_off' : 'voice_on')}
            </button>
          </div>
          <ol className="instructions">
            {PROMPTS.map((key, i) => (
              <li key={key} className={reading === i ? 'reading' : ''}>
                {t(key)}
              </li>
            ))}
          </ol>
          <p className="setup-note">{hindi ? rubric.hi.setup : rubric.setup}</p>
          {rubric.draft && <p className="draft-note">{t('draft_task')}</p>}
          <h2>{t('look_for')}</h2>
          <ul className="steps-preview">
            {rubric.steps.map((s, i) => {
              const label = hindi ? (rubric.hi.steps[s.id] ?? s.label) : s.label;
              return (
                <li key={s.id}>
                  {label}
                  {s.critical && <span className="tag">{t('must_pass')}</span>}
                  <Listen path={clipPath(rubric.id, lang, s.id)} text={label} clips={clips} label={t('listen_step', { n: i + 1 })}>
                    {t('listen')}
                  </Listen>
                </li>
              );
            })}
          </ul>
        </div>

        {open && !session.hasPhoto ? (
          <PhotoStep session={session} onDone={load} t={t} />
        ) : (
          <div className="capture">
            <div className="viewfinder">
              {camera ? <video ref={preview} autoPlay muted playsInline /> : <p>{t('camera_off')}</p>}
              {recordingSince && (
                <span className="rec">{t('recording_for', { time: clock(Math.max(0, Math.round((now - recordingSince) / 1000))) })}</span>
              )}
              {recordingSince && challenge && (
                <div className="challenge" role="alert">
                  <p>{t('now_do', { text: challengeText! })}</p>
                  <button type="button" className="listen" onClick={() => speak(clips, lang, [challengeText!])}>
                    {t('voice_replay')}
                  </button>
                </div>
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
