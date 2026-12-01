import { useEffect, useState, type FormEvent } from 'react';
import { api, errorCode, ID_LABEL, type AssessmentRow, type IdType, type Me, type Setup } from '../api.ts';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';

const OUTCOME_LABEL = { pass: 'Passed', not_passed: 'Not passed', retake: 'Retake' } as const;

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
    <section className="sheet narrow">
      <h1>Assessor sign-in</h1>
      <p className="lede">Assessors open sessions and sign reviews. Anyone can check a card without signing in.</p>
      <form onSubmit={submit} className="form">
        <label>
          Email
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          Sign in
        </button>
      </form>
      {!hosted && <p className="page-note">No account yet? On this computer, run npm run add-member to create one.</p>}
    </section>
  );
}

function NewSession({ setup, me }: { setup: Setup; me: Me }) {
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
        workerName: String(f.get('workerName')),
        batch: String(f.get('batch')),
        rubricId: String(f.get('rubricId')),
        consent: f.get('consent') === 'on',
        idSeen: String(f.get('idSeen')) as IdType,
      });
      go(`/s/${id}`);
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'invalid_request'
          ? 'Could not open the session. Check every field.'
          : code === 'sign_in'
            ? 'Your sign-in ran out. Reload this page and sign in again.'
            : 'Could not open the session. Check the connection and try again.',
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form">
      <label>
        Worker's full name
        <input name="workerName" required maxLength={80} autoComplete="off" defaultValue={retake.get('worker') ?? ''} />
        <small>The card shows the first name and last initial only.</small>
      </label>
      <label>
        Batch
        <input name="batch" required maxLength={40} placeholder="e.g. BLR-07" autoComplete="off" defaultValue={retake.get('batch') ?? ''} />
      </label>
      <label>
        Task
        <select name="rubricId">
          {setup.rubrics.map((r) => (
            <option key={r.id} value={r.id}>
              {r.trade}: {r.task}
            </option>
          ))}
        </select>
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

function Recent({ rows }: { rows: AssessmentRow[] }) {
  if (rows.length === 0) return null;
  return (
    <>
      <h2>Recent assessments</h2>
      <ul className="recent">
        {rows.map((r) => (
          <li key={r.id}>
            <a href={`/a/${r.id}`} onClick={(e) => (e.preventDefault(), go(`/a/${r.id}`))}>
              {r.workerName}
            </a>
            <span className="muted">
              {r.batch}, {new Date(r.createdAt).toLocaleDateString('en-IN')}
            </span>
            <span className={`recent-state ${r.outcome ?? 'open'}`}>{r.outcome ? OUTCOME_LABEL[r.outcome] : 'Not reviewed'}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function StartPage() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [rows, setRows] = useState<AssessmentRow[]>([]);
  const [failed, setFailed] = useState(false);

  function refresh() {
    setFailed(false);
    api.setup().then(setSetup, () => setFailed(true));
    api.me().then(
      (who) => {
        setMe(who);
        api.assessments().then(setRows, () => setRows([]));
      },
      (err) => (errorCode(err) === 'sign_in' ? setMe(null) : setFailed(true)),
    );
  }

  useEffect(refresh, []);

  if (failed) return <Problem message="The server is not reachable." action="Try again" onAction={refresh} />;
  if (!setup || me === undefined) return <p className="page-note">Loading</p>;
  if (!me) return <SignIn hosted={setup.hosted} onDone={refresh} />;

  async function signOut() {
    try {
      await api.logout();
      setMe(null);
      setRows([]);
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="sheet narrow">
      <div className="signed-in">
        <span>
          {me.member.name}, {me.org.name}
        </span>
        <button className="link" onClick={signOut}>
          Sign out
        </button>
      </div>
      <h1>New assessment</h1>
      {me.org.kind === 'agency' ? (
        <>
          <p className="lede">Open a session for one worker. The worker gets a code that works once, for ten minutes.</p>
          <NewSession setup={setup} me={me} />
        </>
      ) : (
        <p className="lede">Employer accounts can check cards now. Requesting assessments comes next.</p>
      )}
      {!setup.speechCheck && (
        <p className="page-note">Speech check is off on this server, so spoken codes will be marked "not checked".</p>
      )}
      <Recent rows={rows} />
    </section>
  );
}
