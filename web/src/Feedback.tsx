import { useRef, useState, type FormEvent } from 'react';
import { api, errorCode, type Feedback, type Rating, type RequestRow } from './api.ts';
import { enter, useGSAP } from './motion.ts';
import { go } from './nav.ts';

const REPORT_ERROR: Record<string, string> = {
  job_already_reported: 'This job already has a report. Use a different job name.',
  reason_needed: 'Say what went wrong, so the agency can check it.',
  too_many_reports: 'This card has reached its limit of reports.',
  card_not_valid: 'This card is no longer valid, so it cannot take reports.',
  invalid_request: 'Give the job a name of at least two characters.',
  sign_in: 'Your sign-in ran out. Reload this page and sign in again.',
};

const day = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function History({ feedback }: { feedback: Feedback }) {
  const list = useRef<HTMLOListElement>(null);
  useGSAP(() => enter(list.current?.lastElementChild), { dependencies: [feedback.reports.length], scope: list });

  if (feedback.reports.length === 0) return <p className="empty">No jobs reported yet.</p>;
  return (
    <ol className="history" ref={list}>
      {feedback.reports.map((r) => (
        <li key={`${r.job}-${r.at}`} className={r.rating}>
          <span className="history-mark">{r.rating === 'good' ? 'Good' : 'Poor'}</span>
          <span className="history-job">
            {r.job}
            {r.reason && <span className="muted">{r.reason}</span>}
          </span>
          <time className="muted">{day(r.at)}</time>
        </li>
      ))}
    </ol>
  );
}

export function JobReports({ request, onSaved }: { request: RequestRow; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState<Rating>('good');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = request.feedback;
  if (!feedback) return null;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      await api.reportJob(request.id, { job: String(f.get('job')), rating, reason: String(f.get('reason')) });
      form.reset();
      setRating('good');
      onSaved();
    } catch (err) {
      setError(REPORT_ERROR[errorCode(err)] ?? 'Could not save the report. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="reports">
      <div className="reports-head">
        <span>
          Jobs reported: <strong className="good-text">{feedback.good} good</strong>, <strong className="poor-text">{feedback.poor} poor</strong>
        </span>
        {request.card === 'valid' && (
          <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Close' : 'Report a job'}
          </button>
        )}
      </div>
      {feedback.flagged && <p className="flag-note">The agency has been asked to review this card.</p>}
      {open && request.card === 'valid' && (
        <form className="form panel" onSubmit={submit}>
          <label>
            Job or site
            <input name="job" required minLength={2} maxLength={80} autoComplete="off" placeholder="e.g. Block C wiring" />
          </label>
          <div className="segmented wide" role="group" aria-label="How did the work go?">
            {(['good', 'poor'] as const).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={rating === value}
                className={rating === value ? `on ${value === 'good' ? 'done' : 'not_done'}` : ''}
                onClick={() => setRating(value)}
              >
                {value === 'good' ? 'Good work' : 'Poor work'}
              </button>
            ))}
          </div>
          <label>
            {rating === 'poor' ? 'What went wrong' : 'Note (optional)'}
            <input name="reason" required={rating === 'poor'} maxLength={300} autoComplete="off" />
            <small>Seen by you and the agency only. The public card shows counts.</small>
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy}>
            Save report
          </button>
        </form>
      )}
      {(open || feedback.reports.length > 0) && <History feedback={feedback} />}
    </div>
  );
}

function ReviewCard({ request, onDone }: { request: RequestRow & { feedback: Feedback; credentialId: string }; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const card = `/c/${request.credentialId}`;

  async function decide(work: (id: string, reason: string) => Promise<unknown>) {
    if (note.trim().length < 3) {
      setError('Write a short note about your decision first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await work(request.credentialId, note.trim());
      onDone();
    } catch (err) {
      setError(errorCode(err) === 'sign_in' ? REPORT_ERROR.sign_in! : 'Could not save your decision. Reload and try again.');
      setBusy(false);
    }
  }

  return (
    <li className="panel review-card">
      <p className="review-card-title">
        <strong>{request.workerName}</strong>
        <a href={card} onClick={(e) => (e.preventDefault(), go(card))}>
          Open the card
        </a>
      </p>
      <p className="muted">Reported by {request.employerName}</p>
      <History feedback={request.feedback} />
      <label className="field">
        Your note
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="What you checked, and why" />
        <small>If you withdraw the card, this note is shown on it.</small>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="button" className="secondary" disabled={busy} onClick={() => decide(api.keepCard)}>
          Keep the card
        </button>
        <button type="button" className="primary stop" disabled={busy} onClick={() => decide(api.revoke)}>
          Withdraw the card
        </button>
      </div>
    </li>
  );
}

export function ReviewQueue({ rows, onDone }: { rows: RequestRow[]; onDone: () => void }) {
  const flaggedRows = rows.flatMap((r) =>
    r.card === 'valid' && r.credentialId && r.feedback?.flagged ? [{ ...r, credentialId: r.credentialId, feedback: r.feedback }] : [],
  );
  if (flaggedRows.length === 0) return null;
  return (
    <section>
      <h2>Cards to review</h2>
      <p className="muted">Three poor job reports in a row. The card stays valid until you decide.</p>
      <ul className="stack">
        {flaggedRows.map((r) => (
          <ReviewCard key={r.id} request={r} onDone={onDone} />
        ))}
      </ul>
    </section>
  );
}
