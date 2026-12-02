import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { CHALLENGE, missingFromReview, type Missing } from '../missing.ts';
import { attention, useGSAP } from '../motion.ts';
import {
  api,
  clock,
  errorCode,
  ID_LABEL,
  type Assessment,
  type Blocker,
  type ChallengeMark,
  type FaceResult,
  type LiveProblem,
  type Mark,
  type Outcome,
  type SamePerson,
  type StepMark,
} from '../api.ts';
import { readDraft, saveDraft } from '../draft.ts';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';

// Expired picture links are renewed at most this often.
const RENEW_EVERY_MS = 30_000;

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
  person_not_confirmed: 'you did not confirm the worker in the video is the person in your photo',
};

const SAME: [SamePerson, string][] = [
  ['yes', 'Same person'],
  ['no', 'Not the same'],
  ['cant_tell', "Can't tell"],
];

const FACE_TEXT: Record<FaceResult, string> = {
  match: 'The face model rates the faces as similar.',
  unsure: 'The face model is unsure.',
  no_match: 'The face model rates the faces as different. Look closely.',
  no_face: 'The face model found no clear face in your photo or the video.',
};

const PROBLEM_TEXT: Record<LiveProblem, string> = {
  no_chunks: 'no pieces arrived while recording',
  faster_than_real_time: 'the video is longer than the time it took to arrive',
  challenge_not_shown: 'the on-screen instruction was never shown',
};

const ERROR_TEXT: Record<string, string> = {
  not_your_assessment: 'Only the assessor who opened this session can sign it.',
  signing_off: 'This server cannot issue cards into the live database. Sign this review on the live site.',
  missing_marks: 'Mark every step first.',
  test_without_time: 'A passed physical test needs a time. Select the step, then click the frame that shows the result.',
  face_not_checked: 'Compare faces first.',
  face_note_needed: 'Write how you confirmed who did the task.',
  invalid_request: 'Answer every question: each step, the instruction, and whether it is the same person.',
  challenge_not_marked: 'Mark whether the worker did the on-screen instruction.',
  challenge_time: 'Click the frame where the worker does the instruction. It must be within 20 seconds after it appeared.',
  time_out_of_range: 'A step points past the end of the video. Select it and click a frame again.',
  already_reviewed: 'This review has already been signed. Reload the page.',
  sign_in: 'Your sign-in ran out. Sign in again in another tab, then try again here. Your marks are kept.',
  offline: 'No connection. Check the network, then try again.',
  busy: 'The server is busy. Try again.',
};

function WorkerLinks({ links }: { links: { card: string; remove: string } }) {
  const [copied, setCopied] = useState<'card' | 'remove' | null>(null);
  const message = [
    `Your HunarPass card: ${links.card}`,
    `To delete your data, open this link. Do not share it: ${links.remove}`,
    '',
    `आपका HunarPass कार्ड: ${links.card}`,
    `अपना डेटा मिटाने के लिए यह लिंक खोलें। इसे किसी को न दें: ${links.remove}`,
  ].join('\n');

  async function copy(which: 'card' | 'remove') {
    try {
      await navigator.clipboard.writeText(links[which]);
      setCopied(which);
    } catch {
      setCopied(null);
    }
  }

  return (
    <section className="worker-links">
      <h2>Give the worker both links</h2>
      <dl>
        <div>
          <dt>The card. Anyone may see it.</dt>
          <dd>
            <span className="url">{links.card}</span>
            <button className="link" onClick={() => copy('card')}>
              {copied === 'card' ? 'Copied' : 'Copy'}
            </button>
          </dd>
        </div>
        <div>
          <dt>The delete link. For the worker only.</dt>
          <dd>
            <span className="url">{links.remove}</span>
            <button className="link" onClick={() => copy('remove')}>
              {copied === 'remove' ? 'Copied' : 'Copy'}
            </button>
          </dd>
        </div>
      </dl>
      <a className="secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
        Send both on WhatsApp
      </a>
      <p className="muted">
        The delete link removes the worker's video, photos and name for good, and anyone holding it can use it. Send it to the worker
        and nobody else.
      </p>
    </section>
  );
}

const LOAD_PROBLEM: Record<string, 'sign_in' | 'missing' | 'deleted'> = { sign_in: 'sign_in', not_found: 'missing', deleted: 'deleted' };

type CardPhoto = { stepId: string; at: number; canvas: HTMLCanvasElement; url: string; keep: boolean };

function score(n: number | null): string {
  return n === null ? 'no face' : n.toFixed(2);
}

export function ReviewPage({ assessmentId }: { assessmentId: string }) {
  const [a, setA] = useState<Assessment | null>(null);
  const [draft] = useState(() => readDraft(assessmentId));
  const [marks, setMarks] = useState<Record<string, StepMark>>(draft?.marks ?? {});
  const [challenge, setChallenge] = useState<ChallengeMark | null>(draft?.challenge ?? null);
  const [faceNote, setFaceNote] = useState(draft?.faceNote ?? '');
  const [samePerson, setSamePerson] = useState<SamePerson | null>(draft?.samePerson ?? null);
  const [loadProblem, setLoadProblem] = useState<'sign_in' | 'missing' | 'deleted' | 'unreachable' | null>(null);
  const [photos, setPhotos] = useState<CardPhoto[] | null>(null);
  const [photosChecked, setPhotosChecked] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const renewed = useRef(0);

  async function reload(): Promise<Assessment> {
    const data = await api.assessment(assessmentId);
    renewed.current = Date.now();
    setA(data);
    if (data.review) setMarks(data.review.marks);
    return data;
  }

  function load() {
    setLoadProblem(null);
    reload().then(
      // Start at the first step that still needs a time.
      (data) => setActive(data.review ? null : (data.rubric.steps.find((s) => draft?.marks[s.id]?.at == null)?.id ?? null)),
      (err) => {
        setLoadProblem(LOAD_PROBLEM[errorCode(err)] ?? 'unreachable');
      },
    );
  }

  useEffect(load, [assessmentId]);

  const signed = Boolean(a?.review);
  useEffect(() => {
    saveDraft(assessmentId, signed ? null : { marks, challenge, samePerson, faceNote });
  }, [assessmentId, signed, marks, challenge, samePerson, faceNote]);

  // Picture links last ten minutes, shorter than some reviews.
  function renewLinks() {
    if (Date.now() - renewed.current < RENEW_EVERY_MS) return;
    renewed.current = Date.now();
    reload().catch(() => {});
  }

  useGSAP(() => attention(document.querySelector('.step-marks li.active')), { dependencies: [active] });

  if (loadProblem === 'sign_in') {
    return <Problem message="Video submitted. The assessor signs in on their own device to review it." action="Sign in" onAction={() => go('/')} />;
  }
  if (loadProblem === 'unreachable') return <Problem message="Could not reach the server." action="Try again" onAction={load} />;
  if (loadProblem === 'deleted') return <p className="page-note">The worker deleted this record. Nothing about them is kept.</p>;
  if (!a) return <p className="page-note">{loadProblem === 'missing' ? 'Assessment not found.' : 'Loading'}</p>;
  const locked = a.review !== null;
  const busy = status !== null;
  const shownAt = a.live.challengeAtS;

  function setMark(stepId: string, mark: Mark) {
    if (stepId === CHALLENGE) setChallenge((c) => ({ mark, at: c?.at ?? null }));
    else setMarks((m) => ({ ...m, [stepId]: { mark, at: m[stepId]?.at ?? null } }));
    setActive(stepId);
  }

  function pickFrame(second: number) {
    if (player.current) player.current.currentTime = second;
    if (locked || !active || !a) return;
    if (active === CHALLENGE) {
      setChallenge((c) => ({ mark: c?.mark ?? 'done', at: second }));
      setActive(a.rubric.steps.find((s) => marks[s.id]?.at == null)?.id ?? null);
      return;
    }
    setMarks((m) => ({ ...m, [active]: { mark: m[active]?.mark ?? 'done', at: second } }));
    const next = a.rubric.steps.find((s) => s.id !== active && marks[s.id]?.at == null);
    setActive(next?.id ?? (shownAt !== null && challenge?.at == null ? CHALLENGE : null));
  }

  async function compare() {
    setStatus('Comparing faces on this device. The first time takes up to a minute.');
    setError(null);
    try {
      const { compareFaces } = await import('../face.ts');
      const fresh = await reload();
      const { scores, embedding } = fresh.photo
        ? await compareFaces(fresh.photo, fresh.faceStart, fresh.faceEnd)
        : { scores: { startVsPhoto: null, endVsPhoto: null, startVsEnd: null }, embedding: null };
      await api.face(fresh.id, scores, embedding);
      await reload();
    } catch (err) {
      setError(ERROR_TEXT[errorCode(err)] ?? 'The face check could not run on this device. Check the connection and try again.');
    } finally {
      setStatus(null);
    }
  }

  async function preparePhotos() {
    setError(null);
    setStatus('Blurring faces on the step photos');
    try {
      const { blurFaces } = await import('../face.ts');
      const fresh = await reload();
      const made: CardPhoto[] = [];
      for (const s of fresh.rubric.steps) {
        const at = marks[s.id]?.at;
        const frame = at == null ? undefined : fresh.frames[at];
        if (at == null || !frame) continue;
        const canvas = await blurFaces(frame);
        made.push({ stepId: s.id, at, canvas, url: canvas.toDataURL('image/jpeg', 0.85), keep: true });
      }
      setPhotos(made);
      setPhotosChecked(false);
    } catch (err) {
      setError(ERROR_TEXT[errorCode(err)] ?? 'Could not prepare the photos on this device. Check the connection and try again.');
    } finally {
      setStatus(null);
    }
  }

  async function blurAt(index: number, e: MouseEvent<HTMLImageElement>) {
    const photo = photos?.[index];
    if (!photo) return;
    // Read the click position before awaiting; the event's target is gone afterwards.
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * photo.canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * photo.canvas.height;
    const { pixelate } = await import('../face.ts');
    const size = photo.canvas.width * 0.22;
    pixelate(photo.canvas, x - size / 2, y - size * 0.6, size, size * 1.2);
    setPhotos((all) => all && all.map((p, i) => (i === index ? { ...p, url: p.canvas.toDataURL('image/jpeg', 0.85) } : p)));
    setPhotosChecked(false);
  }

  async function sign() {
    if (!a) return;
    setError(null);
    const timed = a.rubric.steps.filter((s) => marks[s.id]?.at != null);
    const current = photos !== null && timed.length === photos.length && photos.every((p) => marks[p.stepId]?.at === p.at);
    if (timed.length > 0 && !current) {
      setError(photos ? 'Step times changed. Prepare the card photos again.' : 'Prepare the card photos first.');
      return;
    }
    const kept = (photos ?? []).filter((p) => p.keep);
    if (kept.length > 0 && !photosChecked) {
      setError('Check every card photo and tick the box to confirm no face can be recognised.');
      return;
    }
    try {
      setStatus('Uploading the card photos');
      const { toJpeg } = await import('../face.ts');
      for (const p of kept) await api.publicFrame(a.id, p.stepId, await toJpeg(p.canvas));
      setStatus('Signing');
      await api.review(a.id, {
        marks,
        challenge: shownAt === null ? null : challenge,
        samePerson,
        faceNote: faceNote.trim() || null,
        publicSteps: kept.map((p) => p.stepId),
      });
      await reload();
    } catch (err) {
      setError(ERROR_TEXT[errorCode(err)] ?? 'Could not save the review. Try again.');
    } finally {
      setStatus(null);
    }
  }

  const missing: Missing[] =
    locked || !a.canSign
      ? []
      : missingFromReview(a.rubric.steps, marks, shownAt === null ? undefined : challenge, {
          compared: a.face !== null,
          samePerson,
          noteNeeded: a.face !== null && (samePerson === 'no' || samePerson === 'cant_tell' || a.face.result === 'no_match') && !faceNote.trim(),
        });

  function fix(item: Missing) {
    setActive(item.id);
    const target = item.id === null ? '.identity' : item.id === CHALLENGE ? '.challenge-step' : `[data-step="${item.id}"]`;
    document.querySelector(target)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const stepAt = new Map(Object.entries(marks).flatMap(([id, m]) => (m.at == null ? [] : [[m.at, id]])));
  const source =
    a.live.status === 'live'
      ? 'Recorded live in the app'
      : a.live.status === 'file'
        ? 'Uploaded file, not recorded live'
        : `Recorded in the app, not shown to be live: ${a.live.problems.map((p) => PROBLEM_TEXT[p]).join('; ')}`;

  return (
    <section className="sheet review">
      <div className="review-head">
        <div>
          <h1>{a.workerName}</h1>
          <p className="meta">
            Batch {a.batch}. Code {a.code}. {a.rubric.trade}: {a.rubric.task}
          </p>
          {a.rubric.draft && <p className="draft-note">Draft task: a trade assessor has not yet reviewed these steps. The card says so.</p>}
        </div>
        <p className={`source ${a.live.status === 'live' ? 'camera' : 'file'}`}>{source}</p>
      </div>

      <dl className="checks">
        <div className={a.reusedFrom ? 'flag' : 'ok'}>
          <dt>Earlier videos</dt>
          <dd>
            {a.reusedFrom
              ? `Matches the video for ${a.reusedFrom.workerName || 'a worker who later deleted their record'}, ${a.reusedFrom.batch ? `batch ${a.reusedFrom.batch}` : 'from another organisation'} (${Math.round(a.reusedFrom.ratio * 100)}% of frames). A card cannot be issued.`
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

      <section className="identity">
        <h2>Who did the task</h2>
        <p>Photo ID checked in person: {ID_LABEL[a.idSeen]}</p>
        <ul className="faces">
          {a.photo && (
            <li className="reference">
              <figure>
                <img src={a.photo} alt="Photo taken by the assessor" onError={renewLinks} />
                <figcaption>Your photo</figcaption>
              </figure>
            </li>
          )}
          {a.faceStart.map((src, i) => (
            <li key={i}>
              <figure>
                <img src={src} alt={`Video start, still ${i + 1}`} loading="lazy" onError={renewLinks} />
                <figcaption>Start</figcaption>
              </figure>
            </li>
          ))}
          {a.faceEnd.map((src, i) => (
            <li key={i}>
              <figure>
                <img src={src} alt={`Video end, still ${i + 1}`} loading="lazy" onError={renewLinks} />
                <figcaption>End</figcaption>
              </figure>
            </li>
          ))}
        </ul>
        {a.face ? (
          <>
            <p className={`face-result ${a.face.result}`}>{FACE_TEXT[a.face.result]}</p>
            <p className="muted">
              Similarity, from 0 to 1: photo and start {score(a.face.scores.startVsPhoto)}, photo and end {score(a.face.scores.endVsPhoto)},
              start and end {score(a.face.scores.startVsEnd)}. This model cannot reliably tell similar-looking people apart, so it only
              advises. You decide.
            </p>
            {a.face.lookalikes.length > 0 && (
              <div className="lookalikes">
                <p>Looks like workers assessed under other names:</p>
                <ul>
                  {a.face.lookalikes.map((l) => (
                    <li key={`${l.workerName}-${l.batch}`}>
                      {l.workerName}, batch {l.batch} ({l.score.toFixed(2)})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {locked ? (
              <>
                <p>
                  Your answer: {SAME.find(([v]) => v === a.face?.samePerson)?.[1] ?? 'not given'}
                </p>
                {a.face.note && <p>Your note: {a.face.note}</p>}
              </>
            ) : (
              <>
                <p>Is the worker in the video the person in your photo, at the start and at the end?</p>
                <div className="segmented" role="group" aria-label="Same person">
                  {SAME.map(([value, label]) => (
                    <button
                      key={value}
                      aria-pressed={samePerson === value}
                      className={samePerson === value ? `on ${value === 'yes' ? 'done' : value === 'no' ? 'not_done' : 'cant_tell'}` : ''}
                      onClick={() => setSamePerson(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {(samePerson === 'no' || samePerson === 'cant_tell' || a.face.result === 'no_match') && (
                  <label>
                    How did you confirm who did the task, or what was wrong?
                    <textarea value={faceNote} maxLength={300} onChange={(e) => setFaceNote(e.target.value)} />
                  </label>
                )}
              </>
            )}
          </>
        ) : a.canSign && !locked ? (
          <button className="primary" onClick={compare} disabled={busy}>
            Compare faces
          </button>
        ) : (
          <p className="muted">Faces not compared yet.</p>
        )}
      </section>

      <div className="review-grid">
        <div>
          {a.video && <video ref={player} src={a.video} controls playsInline className="player" onError={renewLinks} />}
          <p className="hint">
            {locked
              ? 'Click a frame to jump the video there.'
              : active
                ? `Now click the frame that shows ${active === CHALLENGE ? 'the instruction being done' : `step ${a.rubric.steps.findIndex((s) => s.id === active) + 1}`}.`
                : 'Select a step on the right, then click the frame that shows it.'}
          </p>
          <ol className="contact-sheet">
            {a.frames.map((src, i) => {
              const owner = stepAt.get(i);
              const isChallenge = challenge?.at === i;
              return (
                <li key={i}>
                  <button className={owner || isChallenge ? 'framed' : ''} onClick={() => pickFrame(i)}>
                    <img src={src} alt={`Frame at ${clock(i)}`} loading="lazy" onError={renewLinks} />
                    <span className="t">{clock(i)}</span>
                    {owner && <span className="frame-step">{a.rubric.steps.findIndex((s) => s.id === owner) + 1}</span>}
                    {isChallenge && !owner && <span className="frame-step">!</span>}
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
                <li
                  key={s.id}
                  data-step={s.id}
                  className={`${active === s.id && !locked ? 'active' : ''}${!locked && s.physicalTest && m?.at == null ? ' untimed' : ''}`}
                  onClick={() => !locked && setActive(s.id)}
                >
                  <button type="button" className="step-line" disabled={locked} aria-pressed={active === s.id}>
                    <span className="n">{i + 1}</span>
                    <span>
                      {s.label}
                      {s.critical && <span className="tag">must pass</span>}
                    </span>
                  </button>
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
            {shownAt !== null && !locked && (
              <li
                className={`challenge-step${active === CHALLENGE ? ' active' : ''}`}
                onClick={() => setActive(CHALLENGE)}
              >
                <button type="button" className="step-line" aria-pressed={active === CHALLENGE}>
                  <span className="n">!</span>
                  <span>
                    At {clock(shownAt)} the app asked: "{a.live.challenge}". Did the worker do it?
                  </span>
                </button>
                <div className="step-controls">
                  <div className="segmented" role="group" aria-label="Mark the on-screen instruction">
                    {MARKS.map(([value, label]) => (
                      <button
                        key={value}
                        aria-pressed={challenge?.mark === value}
                        className={challenge?.mark === value ? `on ${value}` : ''}
                        onClick={(e) => (e.stopPropagation(), setMark(CHALLENGE, value))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="at">{challenge?.at != null ? `at ${clock(challenge.at)}` : 'needs a time'}</span>
                </div>
              </li>
            )}
          </ol>

          {locked && a.review ? (
            <div className={`result ${a.review.outcome}`}>
              <p className="result-title">{OUTCOME_TEXT[a.review.outcome]}</p>
              {a.credentialId ? (
                <>
                  <button className="primary" onClick={() => go(`/c/${a.credentialId}`)}>
                    Open the card
                  </button>
                  {a.links && <WorkerLinks links={a.links} />}
                </>
              ) : (
                <>
                  {a.review.outcome === 'pass' && <p>Card not issued: {a.blockers.map((b) => BLOCKER_TEXT[b]).join('; ')}.</p>}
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
              {a.canSign && (
                <section className="card-photos">
                  <h2>Photos for the public card</h2>
                  <p>
                    Faces are blurred automatically, but faces that are covered or at the edge get missed. Click any face still
                    visible to blur it, or leave the photo out.
                  </p>
                  <button className="secondary" onClick={preparePhotos} disabled={busy}>
                    {photos ? 'Prepare the photos again' : 'Prepare card photos'}
                  </button>
                  {photos && (
                    <>
                      <ul className="card-photo-list">
                        {photos.map((p, i) => (
                          <li key={p.stepId} className={p.keep ? '' : 'left-out'}>
                            <img src={p.url} alt={`Step ${a.rubric.steps.findIndex((s) => s.id === p.stepId) + 1}, click a face to blur it`} onClick={(e) => blurAt(i, e)} />
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={!p.keep}
                                onChange={(e) => setPhotos((all) => all && all.map((q, j) => (j === i ? { ...q, keep: !e.target.checked } : q)))}
                              />
                              <span>Leave out of the card</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      <label className="check">
                        <input type="checkbox" checked={photosChecked} onChange={(e) => setPhotosChecked(e.target.checked)} />
                        <span>I checked every photo I kept: no face can be recognised.</span>
                      </label>
                    </>
                  )}
                </section>
              )}
              {a.canSign ? (
                <p>
                  Signing as <strong>{a.witness?.name}</strong>, {a.witness?.role}. Your name goes on the card.
                </p>
              ) : (
                <p>Only {a.witness?.name ?? 'the assessor who opened this session'} can sign this review.</p>
              )}
              {a.canSign && (
                <div className="todo" aria-live="polite">
                  {missing.length === 0 ? (
                    <p className="todo-done">Every answer is in. Check the card photos, then sign.</p>
                  ) : (
                    <>
                      <p>
                        <strong>
                          {missing.length} {missing.length === 1 ? 'thing' : 'things'} left before you sign
                        </strong>
                      </p>
                      <ul>
                        {missing.map((item) => (
                          <li key={`${item.id}-${item.text}`}>
                            <button type="button" onClick={() => fix(item)}>
                              {item.text}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
              {status && (
                <p className="status" role="status">
                  {status}
                </p>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="primary" disabled={busy || !a.canSign} onClick={sign}>
                Sign the review
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
