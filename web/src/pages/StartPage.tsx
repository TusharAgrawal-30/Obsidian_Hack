import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  errorCode,
  ID_LABEL,
  type AssessmentRow,
  type CardState,
  type IdType,
  type Me,
  type RequestRow,
  type RequestStatus,
  type Rubric,
  type Setup,
} from '../api.ts';
import { JobReports, ReviewQueue } from '../Feedback.tsx';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';

const OUTCOME_LABEL = { pass: 'Passed', not_passed: 'Not passed', retake: 'Retake' } as const;

const REQUEST_LABEL: Record<RequestStatus, string> = {
  open: 'Waiting for the agency',
  in_progress: 'Test started',
  done: 'Card issued',
  cancelled: 'Cancelled',
};

const CARD_LABEL: Record<CardState, string> = {
  valid: 'valid',
  revoked: 'withdrawn by the agency',
  invalid_signature: 'changed after issue, do not rely on it',
  deleted: 'deleted by the worker',
};

const REQUEST_ERROR: Record<string, string> = {
  no_credits: 'No credits left. Ask HunarPass for more.',
  bad_phone: 'Enter a 10-digit Indian mobile number, or leave it empty.',
  no_agency: 'This account is not linked to an assessment agency yet.',
  request_started: 'The agency has already started this test, so it cannot be cancelled.',
  invalid_request: 'Check every field.',
  sign_in: 'Your sign-in ran out. Reload this page and sign in again.',
};

const taskName = (rubrics: Rubric[], id: string) => {
  const r = rubrics.find((x) => x.id === id);
  return r ? `${r.trade}: ${r.task}` : id;
};

const shortDate = (ms: number) => new Date(ms).toLocaleDateString('en-IN');

function SignIn({ onDone, hosted }: { onDone: () => void; hosted: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.login(String(f.get('email')), String(f.get('password')));
      onDone();
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'too_many_attempts'
          ? 'Too many tries. Wait 15 minutes.'
          : code === 'wrong_login' || code === 'invalid_request'
            ? 'Email or password is wrong.'
            : 'Could not sign in. Check the connection and try again.',
      );
      setBusy(false);
    }
  }

  return (
    <section className="sheet signin">
      <div className="signin-intro">
        <h1>Proof of work someone watched.</h1>
        <p className="lede">One practical test, on camera, with a named witness. The result is a signed card anyone can check by scanning it.</p>
        <ol className="flow">
          <li>
            <strong>Record</strong>
            <span>The worker does the task in one take.</span>
          </li>
          <li>
            <strong>Witness</strong>
            <span>An assessor marks each step and signs.</span>
          </li>
          <li>
            <strong>Check</strong>
            <span>Anyone scans the card. Edits and withdrawals show.</span>
          </li>
        </ol>
      </div>
      <form onSubmit={submit} className="form panel">
        <h2>Sign in</h2>
        <p className="muted">For assessors and employers. Checking a card needs no account.</p>
        <label>
          Email
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Signing in' : 'Sign in'}
        </button>
        {!hosted && <small>No account yet? On this computer, run npm run add-member to create one.</small>}
      </form>
    </section>
  );
}

function TaskSelect({ rubrics, defaultValue }: { rubrics: Rubric[]; defaultValue?: string }) {
  return (
    <label>
      Task
      <select name="rubricId" defaultValue={defaultValue}>
        {rubrics.map((r) => (
          <option key={r.id} value={r.id}>
            {r.trade}: {r.task}
            {r.draft ? ' (draft)' : ''}
          </option>
        ))}
      </select>
      {rubrics.some((r) => r.draft) && <small>Draft tasks have not yet been reviewed by a trade assessor. Their cards say so.</small>}
    </label>
  );
}

function NewSession({ setup, me, request, onCancel }: { setup: Setup; me: Me; request: RequestRow | null; onCancel: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const retake = new URLSearchParams(location.search);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.createSession({
        workerName: request?.workerName ?? String(f.get('workerName')),
        batch: String(f.get('batch')),
        rubricId: request?.rubricId ?? String(f.get('rubricId')),
        consent: f.get('consent') === 'on',
        idSeen: String(f.get('idSeen')) as IdType,
        requestId: request?.id ?? null,
      });
      go(`/s/${id}`);
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'invalid_request'
          ? 'Could not open the session. Check every field.'
          : code === 'request_closed'
            ? 'The employer cancelled this request.'
            : code === 'sign_in'
              ? 'Your sign-in ran out. Reload this page and sign in again.'
              : 'Could not open the session. Check the connection and try again.',
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form">
      {request ? (
        <div className="from-request">
          <p>
            For <strong>{request.employerName}</strong>: {request.workerName}, {taskName(setup.rubrics, request.rubricId)}
          </p>
          <button type="button" className="link" onClick={onCancel}>
            Open a session without this request
          </button>
        </div>
      ) : (
        <>
          <label>
            Worker's full name
            <input name="workerName" required maxLength={80} autoComplete="off" defaultValue={retake.get('worker') ?? ''} />
            <small>The card shows the first name and last initial only.</small>
          </label>
          <TaskSelect rubrics={setup.rubrics} />
        </>
      )}
      <label>
        Batch
        <input name="batch" required maxLength={40} placeholder="e.g. BLR-07" autoComplete="off" defaultValue={retake.get('batch') ?? ''} />
      </label>
      <label>
        Photo ID you checked in person
        <select name="idSeen" required defaultValue="">
          <option value="" disabled>
            Choose one
          </option>
          {setup.idTypes.map((t) => (
            <option key={t} value={t}>
              {ID_LABEL[t]}
            </option>
          ))}
        </select>
        <small>Only the type is saved. Do not photograph or upload the ID.</small>
      </label>
      <p className="witness-line">
        Witness: <strong>{me.member.name}</strong>, {me.member.role}, {me.org.name}
      </p>
      <label className="check">
        <input type="checkbox" name="consent" />
        <span>
          The worker agrees that anyone who scans the card can watch the full video, face included. Without this, the card shows
          step photos with faces blurred.
        </span>
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>
        Issue code
      </button>
    </form>
  );
}

function Queue({ rows, rubrics, onStart }: { rows: RequestRow[]; rubrics: Rubric[]; onStart: (r: RequestRow) => void }) {
  const waiting = rows.filter((r) => r.status === 'open' || r.status === 'in_progress');
  if (waiting.length === 0) {
    return (
      <>
        <h2>Requests from employers</h2>
        <p className="empty">No requests are waiting.</p>
      </>
    );
  }
  return (
    <>
      <h2>Requests from employers</h2>
      <ul className="queue">
        {waiting.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.workerName}</strong>
              <span className="muted">
                {taskName(rubrics, r.rubricId)}. From {r.employerName}, {shortDate(r.createdAt)}
              </span>
              {r.phone && <a href={`tel:+91${r.phone}`}>+91 {r.phone}</a>}
              {r.note && <span className="note">{r.note}</span>}
            </div>
            <div className="queue-action">
              <span className={`recent-state ${r.status === 'open' ? 'open' : 'started'}`}>{REQUEST_LABEL[r.status]}</span>
              <button className="secondary" onClick={() => onStart(r)}>
                {r.status === 'open' ? 'Start session' : 'Start again'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Recent({ rows }: { rows: AssessmentRow[] }) {
  if (rows.length === 0) {
    return (
      <>
        <h2>Recent assessments</h2>
        <p className="empty">Nothing recorded yet. Open a session and the test appears here.</p>
      </>
    );
  }
  return (
    <>
      <h2>Recent assessments</h2>
      <ul className="recent">
        {rows.map((r) =>
          r.deleted ? (
            <li key={r.id}>
              <span className="muted">Deleted by the worker</span>
              <span className="muted">
                {r.batch}, {shortDate(r.createdAt)}
              </span>
            </li>
          ) : (
            <li key={r.id}>
              <a href={`/a/${r.id}`} onClick={(e) => (e.preventDefault(), go(`/a/${r.id}`))}>
                {r.workerName}
              </a>
              <span className="muted">
                {r.batch}, {shortDate(r.createdAt)}
              </span>
              <span className={`recent-state ${r.outcome ?? 'open'}`}>{r.outcome ? OUTCOME_LABEL[r.outcome] : 'Not reviewed'}</span>
            </li>
          ),
        )}
      </ul>
    </>
  );
}

function AgencyHome({ setup, me }: { setup: Setup; me: Me }) {
  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [request, setRequest] = useState<RequestRow | null>(null);

  const loadRequests = () => api.requests().then(setRequests, () => setRequests([]));

  useEffect(() => {
    api.assessments().then(setAssessments, () => setAssessments([]));
    loadRequests();
  }, []);

  function start(r: RequestRow) {
    setRequest(r);
    scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="columns">
      <div>
        <h1>New assessment</h1>
        <p className="lede">Open a session for one worker. The worker gets a code that works once, for ten minutes.</p>
        <div className="panel">
          <NewSession key={request?.id ?? 'own'} setup={setup} me={me} request={request} onCancel={() => setRequest(null)} />
        </div>
        {!setup.speechCheck && <p className="muted">Speech check is off on this server, so spoken codes will be marked "not checked".</p>}
      </div>
      <div>
        <ReviewQueue rows={requests} onDone={loadRequests} />
        <Queue rows={requests} rubrics={setup.rubrics} onStart={start} />
        <Recent rows={assessments} />
      </div>
    </div>
  );
}

function EmployerHome({ setup, me, onCredits }: { setup: Setup; me: Me; onCredits: () => void }) {
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const credits = me.org.credits ?? 0;

  function refresh() {
    api.requests().then(setRows, () => setRows([]));
    onCredits();
  }

  useEffect(() => {
    api.requests().then(setRows, () => setRows([]));
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      await api.createRequest({
        workerName: String(f.get('workerName')),
        phone: String(f.get('phone')),
        rubricId: String(f.get('rubricId')),
        note: String(f.get('note')),
      });
      form.reset();
      refresh();
    } catch (err) {
      setError(REQUEST_ERROR[errorCode(err)] ?? 'Could not send the request. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    setError(null);
    try {
      await api.cancelRequest(id);
      refresh();
    } catch (err) {
      setError(REQUEST_ERROR[errorCode(err)] ?? 'Could not cancel. Check the connection and try again.');
    }
  }

  return (
    <div className="columns">
      <div>
      <h1>Request an assessment</h1>
      <p className="lede">
        {me.org.agencyName ?? 'Your assessment agency'} tests the worker on camera and signs the card. The card belongs to the worker,
        whether or not you hire them.
      </p>
      <p className="credits">
        <strong>{credits}</strong> {credits === 1 ? 'request' : 'requests'} left. This is a pilot: requests are free and no payment is
        taken.
      </p>
      <form onSubmit={submit} className="form panel">
        <label>
          Worker's full name
          <input name="workerName" required maxLength={80} autoComplete="off" />
        </label>
        <label>
          Worker's mobile number (optional)
          <input name="phone" type="tel" inputMode="tel" maxLength={20} autoComplete="off" placeholder="98765 43210" />
          <small>Only the agency sees it, to arrange the test. It is removed once the card is issued.</small>
        </label>
        <TaskSelect rubrics={setup.rubrics} />
        <label>
          Note for the agency (optional)
          <input name="note" maxLength={300} autoComplete="off" placeholder="e.g. site address, best time to call" />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" className="primary" disabled={busy || credits < 1}>
          Send request
        </button>
      </form>
      </div>

      <div>
          <h2>Your requests</h2>
          {rows === null && <div className="skeleton" aria-label="Loading requests" />}
          {rows?.length === 0 && <p className="empty">No requests yet. Send one and follow it here until the card is issued.</p>}
          {rows && rows.length > 0 && (
          <ul className="queue">
            {rows.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>{r.workerName || 'Deleted by the worker'}</strong>
                  <span className="muted">
                    {taskName(setup.rubrics, r.rubricId)}. Sent {shortDate(r.createdAt)}
                  </span>
                  {r.credentialId && r.card !== 'deleted' && (
                    <a href={`/c/${r.credentialId}`} onClick={(e) => (e.preventDefault(), go(`/c/${r.credentialId}`))}>
                      Open the card
                    </a>
                  )}
                </div>
                <div className="queue-action">
                  <span className={`recent-state ${r.status === 'done' ? (r.card === 'valid' ? 'pass' : 'not_passed') : r.status === 'cancelled' ? 'retake' : 'open'}`}>
                    {REQUEST_LABEL[r.status]}
                    {r.card && r.card !== 'valid' && `, ${CARD_LABEL[r.card]}`}
                  </span>
                  {r.status === 'open' && (
                    <button className="link" onClick={() => cancel(r.id)}>
                      Cancel and get the credit back
                    </button>
                  )}
                </div>
                {r.card && r.card !== 'deleted' && <JobReports request={r} onSaved={refresh} />}
              </li>
            ))}
          </ul>
          )}
      </div>
    </div>
  );
}

export function StartPage() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  function refresh() {
    setFailed(false);
    api.setup().then(setSetup, () => setFailed(true));
    loadMe();
  }

  function loadMe() {
    api.me().then(setMe, (err) => (errorCode(err) === 'sign_in' ? setMe(null) : setFailed(true)));
  }

  useEffect(refresh, []);

  if (failed) return <Problem message="The server is not reachable." action="Try again" onAction={refresh} />;
  if (!setup || me === undefined) {
    return (
      <section className="sheet" aria-label="Loading">
        <div className="skeleton title" />
        <div className="skeleton tall" />
      </section>
    );
  }
  if (!me) return <SignIn hosted={setup.hosted} onDone={refresh} />;

  async function signOut() {
    try {
      await api.logout();
      setMe(null);
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="sheet">
      <div className="signed-in">
        <span>
          <strong>{me.member.name}</strong>, {me.org.name}
          <span className="tag">{me.org.kind === 'agency' ? 'Assessor' : 'Employer'}</span>
        </span>
        <button className="link" onClick={signOut}>
          Sign out
        </button>
      </div>
      {me.org.kind === 'agency' ? <AgencyHome setup={setup} me={me} /> : <EmployerHome setup={setup} me={me} onCredits={loadMe} />}
    </section>
  );
}
