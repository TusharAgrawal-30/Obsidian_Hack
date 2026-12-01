import { useEffect, useState, type FormEvent } from 'react';
import { api, type Setup } from '../api.ts';
import { go } from '../nav.ts';

export function StartPage() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.setup().then(setSetup, () => setError('The server is not reachable. Start it with npm run dev.'));
  }, []);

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
        witnessId: String(f.get('witnessId')),
        consent: f.get('consent') === 'on',
      });
      go(`/s/${id}`);
    } catch {
      setError('Could not open the session. Check every field.');
      setBusy(false);
    }
  }

  if (!setup) return <p className="page-note">{error ?? 'Loading'}</p>;

  const retake = new URLSearchParams(location.search);

  return (
    <section className="sheet narrow">
      <h1>New assessment</h1>
      <p className="lede">
        The witness opens a session for one worker. The worker gets a code that works once, for ten minutes.
      </p>
      <form onSubmit={submit} className="form">
        <label>
          Worker's full name
          <input name="workerName" required maxLength={80} autoComplete="off" defaultValue={retake.get('worker') ?? ''} />
          <small>The card shows the first name and last initial only.</small>
        </label>
        <label>
          Batch
          <input
            name="batch"
            required
            maxLength={40}
            placeholder="e.g. BLR-07"
            autoComplete="off"
            defaultValue={retake.get('batch') ?? ''}
          />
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
          Witness
          <select name="witnessId">
            {setup.witnesses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}, {w.role}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" name="consent" defaultChecked />
          <span>The worker agrees that anyone who scans the card can watch the video.</span>
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          Issue code
        </button>
      </form>
      {!setup.speechCheck && (
        <p className="page-note">Speech check is off on this server, so spoken codes will be marked "not checked".</p>
      )}
    </section>
  );
}
