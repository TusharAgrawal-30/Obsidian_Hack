import { useEffect, useRef, useState } from 'react';
import { api, ApiError, clock, type Assessment, type Blocker, type Mark, type Outcome, type StepMark } from '../api.ts';
import { go } from '../nav.ts';

const MARKS: [Mark, string][] = [
  ['done', 'Done'],
  ['not_done', 'Not done'],
  ['cant_tell', "Can't tell"],
];

const OUTCOME_TEXT: Record<Outcome, string> = {
  pass: 'Passed',
  not_passed: 'Not passed: a must-pass step was not done',
  retake: 'Retake: a must-pass step could not be seen',
};

const BLOCKER_TEXT: Record<Blocker, string> = {
  reused_video: 'the video matches an earlier record',
  code_not_heard: 'the code was not heard in the first 15 seconds',
};

export function ReviewPage({ assessmentId }: { assessmentId: string }) {
  const [a, setA] = useState<Assessment | null>(null);
  const [marks, setMarks] = useState<Record<string, StepMark>>({});
  const [active, setActive] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const player = useRef<HTMLVideoElement>(null);

  const reload = () =>
    api.assessment(assessmentId).then((data) => {
      setA(data);
      if (data.review) setMarks(data.review.marks);
      else setActive((cur) => cur ?? data.rubric.steps[0]?.id ?? null);
    });

  useEffect(() => {
    reload().catch(() => setError('Assessment not found.'));
  }, [assessmentId]);

  if (!a) return <p className="page-note">{error ?? 'Loading'}</p>;
  const locked = a.review !== null;

  function setMark(stepId: string, mark: Mark) {
    setMarks((m) => ({ ...m, [stepId]: { mark, at: m[stepId]?.at ?? null } }));
    setActive(stepId);
  }

  function pickFrame(second: number) {
    if (player.current) player.current.currentTime = second;
    if (locked || !active || !a) return;
    setMarks((m) => ({ ...m, [active]: { mark: m[active]?.mark ?? 'done', at: second } }));
    const next = a.rubric.steps.find((s) => s.id !== active && marks[s.id]?.at == null);
    setActive(next?.id ?? null);
  }

  async function sign() {
    if (!a) return;
    setBusy(true);
    setError(null);
    try {
      await api.review(a.id, pin, marks);
      await reload();
    } catch (err) {
      const code = err instanceof ApiError ? err.body.error : null;
      setError(
        code === 'wrong_pin'
          ? 'Wrong PIN.'
          : code === 'missing_marks'
            ? 'Mark every step first.'
            : code === 'test_without_time'
              ? 'A passed physical test needs a time. Select the step, then click the frame that shows the result.'
              : 'Could not save the review.',
      );
    } finally {
      setBusy(false);
    }
  }

  const stepAt = new Map(Object.entries(marks).flatMap(([id, m]) => (m.at == null ? [] : [[m.at, id]])));

  return (
    <section className="sheet review">
      <div className="review-head">
        <div>
          <h1>{a.workerName}</h1>
          <p className="meta">
            Batch {a.batch}. Code {a.code}. {a.rubric.trade}: {a.rubric.task}
          </p>
        </div>
        <p className={`source ${a.source}`}>{a.source === 'camera' ? 'Recorded live in the app' : 'Uploaded file, not recorded live'}</p>
      </div>

      <dl className="checks">
        <div className={a.reusedFrom ? 'flag' : 'ok'}>
          <dt>Earlier videos</dt>
          <dd>
            {a.reusedFrom
              ? `Matches the video for ${a.reusedFrom.workerName}, batch ${a.reusedFrom.batch} (${Math.round(a.reusedFrom.ratio * 100)}% of frames). A card cannot be issued.`
              : 'No match with any earlier record.'}
          </dd>
        </div>
        <div className={a.codeCheck === 'heard' ? 'ok' : a.codeCheck === 'not_heard' ? 'flag' : 'unknown'}>
          <dt>Spoken code</dt>
          <dd>
            {a.codeCheck === 'heard' && `Heard ${a.code} in the first 15 seconds.`}
            {a.codeCheck === 'not_heard' && `Did not hear ${a.code} in the first 15 seconds.`}
            {a.codeCheck === 'not_checked' && 'Not checked: speech service unavailable. Look for the code on paper in the first frames.'}
            {a.heard && <span className="heard">Heard: "{a.heard}"</span>}
          </dd>
        </div>
      </dl>

      <div className="review-grid">
        <div>
          {a.video && <video ref={player} src={a.video} controls playsInline className="player" />}
          <p className="hint">
            {locked ? 'Click a frame to jump the video there.' : 'Select a step on the right, then click the frame that shows it.'}
          </p>
          <ol className="contact-sheet">
            {a.frames.map((src, i) => {
              const owner = stepAt.get(i);
              return (
                <li key={src}>
                  <button className={owner ? 'framed' : ''} onClick={() => pickFrame(i)}>
                    <img src={src} alt={`Frame at ${clock(i)}`} loading="lazy" />
                    <span className="t">{clock(i)}</span>
                    {owner && <span className="frame-step">{a.rubric.steps.findIndex((s) => s.id === owner) + 1}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        <div>
          <h2>Steps</h2>
          <ol className="step-marks">
            {a.rubric.steps.map((s, i) => {
              const m = marks[s.id];
              return (
                <li key={s.id} className={active === s.id && !locked ? 'active' : ''} onClick={() => !locked && setActive(s.id)}>
                  <div className="step-line">
                    <span className="n">{i + 1}</span>
                    <span>
                      {s.label}
                      {s.critical && <span className="tag">must pass</span>}
                    </span>
                  </div>
                  <div className="step-controls">
                    <div className="segmented" role="group" aria-label={`Mark step ${i + 1}`}>
                      {MARKS.map(([value, label]) => (
                        <button
                          key={value}
                          disabled={locked}
                          aria-pressed={m?.mark === value}
                          className={m?.mark === value ? `on ${value}` : ''}
                          onClick={(e) => (e.stopPropagation(), setMark(s.id, value))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <span className="at">{m?.at != null ? `at ${clock(m.at)}` : s.physicalTest ? 'needs a time' : 'no time'}</span>
                  </div>
                </li>
              );
            })}
          </ol>

          {locked && a.review ? (
            <div className={`result ${a.review.outcome}`}>
              <p className="result-title">{OUTCOME_TEXT[a.review.outcome]}</p>
              {a.credentialId ? (
                <button className="primary" onClick={() => go(`/c/${a.credentialId}`)}>
                  Open the card
                </button>
              ) : (
                <>
                  {a.review.outcome === 'pass' && (
                    <p>Card not issued: {a.blockers.map((b) => BLOCKER_TEXT[b]).join('; ')}.</p>
                  )}
                  <button
                    className="primary"
                    onClick={() => go(`/?${new URLSearchParams({ worker: a.workerName, batch: a.batch })}`)}
                  >
                    Open a new session for this worker
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="sign">
              <p>
                Signing as <strong>{a.witness?.name}</strong>, {a.witness?.role}. Your name goes on the card.
              </p>
              <label>
                Witness PIN
                <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
              </label>
              {error && <p className="error">{error}</p>}
              <button className="primary" disabled={busy || !pin} onClick={sign}>
                Sign the review
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
