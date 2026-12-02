import { useEffect, useState } from 'react';
import { api, errorText, rupees, type Diagnosis, type Issue, type Setup } from '../api.ts';
import { base64, locate, type Located } from '../device.ts';
import { useLoad, useMe, useSetup } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { go } from '../nav.ts';
import { IssuePicker, PhotoPick } from '../pickers.tsx';
import { ErrorLine, IssueLine, Link, Spinner } from '../ui.tsx';

export function Book() {
  const me = useMe();
  const setup = useSetup();
  if (me.error) return <ErrorLine code={me.error} />;
  if (!me.data || !setup) return <Spinner />;
  if (!me.data.customer) return <CustomerSession onDone={me.reload} />;
  return (
    <>
      <BookForm setup={setup} />
      <MyJobs />
    </>
  );
}

export function CustomerSession({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="sheet"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api('POST', '/customer/session', { name, phone });
          onDone();
        } catch (err) {
          setError(errorText(err));
        }
      }}
    >
      <h1>{t('need_kaarigar')}</h1>
      <p className="muted">{t('customer_intro')}</p>
      <label htmlFor="cs-name">{t('your_name')}</label>
      <input id="cs-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
      <label htmlFor="cs-phone">{t('phone')}</label>
      <input id="cs-phone" type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      <ErrorLine code={error} />
      <button className="primary block huge" style={{ marginTop: 14 }}>
        {t('continue')}
      </button>
      <p className="hint center">Demo: Priya · 9900000001</p>
    </form>
  );
}

type Diagnosed = { diagnosis: Diagnosis; issue: Issue } | null;

function BookForm({ setup }: { setup: Setup }) {
  const { t, pick } = useT();
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [note, setNote] = useState('');
  const [checking, setChecking] = useState(false);
  const [ai, setAi] = useState<Diagnosed | undefined>(undefined);
  // Without an AI key the picker is the whole flow.
  const [picking, setPicking] = useState(!setup.diagnosis);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [address, setAddress] = useState('');
  const [where, setWhere] = useState<Located | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void locate().then(setWhere);
  }, []);

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      const r = await api<{ diagnosis: Diagnosis | null; issue: Issue | null }>('POST', '/diagnose', {
        photo: photo ? await base64(photo) : undefined,
        note,
      });
      const found = r.diagnosis && r.issue ? { diagnosis: r.diagnosis, issue: r.issue } : null;
      setAi(found);
      if (found) setIssue(found.issue);
      setPicking(!found);
    } catch (e) {
      setError(errorText(e));
      setPicking(true);
    } finally {
      setChecking(false);
    }
  };

  const book = async () => {
    if (!issue || !where) return;
    setBusy(true);
    setError(null);
    try {
      const fromAi = ai && ai.issue.id === issue.id;
      const diagnosis = fromAi
        ? { source: 'ai', confidence: ai.diagnosis.confidence, note: ai.diagnosis.note, noteHi: ai.diagnosis.noteHi }
        : { source: 'picked', confidence: null, note: '', noteHi: '' };
      const { id } = await api<{ id: string }>('POST', '/bookings', { issueId: issue.id, note, at: where.at, address, diagnosis });
      if (photo) await api('POST', `/jobs/${id}/photo/problem`, undefined, photo).catch(() => {});
      go(`/t/${id}`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const decided = ai !== undefined || picking;
  return (
    <section className="sheet">
      <h1>{t('book_title')}</h1>
      <PhotoPick label={t('photo_problem')} photo={photo} onPhoto={setPhoto} />
      <label htmlFor="note">{t('describe')}</label>
      <textarea id="note" rows={2} value={note} placeholder={t('describe_ph')} onChange={(e) => setNote(e.target.value)} />

      {!decided && (
        <button className="primary block huge" style={{ marginTop: 12 }} disabled={checking || (!photo && note.trim().length < 3)} onClick={check}>
          {checking ? t('checking') : `✨ ${t('check_photo')}`}
        </button>
      )}
      {!decided && (
        <button className="ghost block" style={{ marginTop: 8 }} onClick={() => setPicking(true)}>
          {t('ai_off')}
        </button>
      )}

      {ai && !picking && (
        <div className="card flat ai-card" style={{ marginTop: 14 }}>
          <div className="muted small">
            {t('ai_says')}
            {ai.diagnosis.confidence !== null && <> · {t('confidence', { p: Math.round(ai.diagnosis.confidence * 100) })}</>}
          </div>
          <IssueLine issue={ai.issue} />
          <p>{pick({ en: ai.diagnosis.note, hi: ai.diagnosis.noteHi })}</p>
          {ai.issue.safety && <p className="small">⚠ {pick({ en: ai.issue.safety, hi: ai.issue.safetyHi })}</p>}
          <button className="ghost small" onClick={() => setPicking(true)}>
            {t('not_right')}
          </button>
        </div>
      )}

      {picking && (
        <div style={{ marginTop: 14 }}>
          <div className="label">{t('ai_off')}</div>
          <IssuePicker setup={setup} value={issue?.id ?? null} onChange={setIssue} />
          {issue && <p className="hint">{t('price_band', { min: rupees(issue.min), max: rupees(issue.max) })}</p>}
        </div>
      )}

      {issue && (
        <>
          <label htmlFor="addr">{t('address')}</label>
          <input id="addr" autoComplete="street-address" value={address} placeholder={t('address_ph')} onChange={(e) => setAddress(e.target.value)} />
          <p className="hint">{where ? (where.demo ? t('location_demo') : `📍 ${t('location_ok')}`) : t('loading')}</p>
          <ErrorLine code={error} />
          <button className="warn block huge" style={{ marginTop: 10 }} disabled={busy || !where || address.trim().length < 3} onClick={book}>
            {t('find_kaarigar')}
          </button>
        </>
      )}
      {!issue && <ErrorLine code={error} />}
    </section>
  );
}

type CustomerHome = {
  jobs: { id: string; status: string; issue: Issue; createdAt: number }[];
  receipts: { id: string; work: string; worker: string; amount: number; at: number; guarantee: boolean }[];
};

function MyJobs() {
  const { t, pick } = useT();
  const { data } = useLoad<CustomerHome>('/customer/home');
  if (!data || (!data.jobs.length && !data.receipts.length)) return null;
  const open = data.jobs.filter((j) => !['completed', 'cancelled', 'no_kaarigar'].includes(j.status));
  return (
    <>
      {open.length > 0 && (
        <section className="card">
          <h2>{t('my_jobs')}</h2>
          <ul className="list">
            {open.map((j) => (
              <li key={j.id}>
                <Link to={`/t/${j.id}`}>{pick(j.issue)}</Link> <span className="badge wait">{j.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.receipts.length > 0 && (
        <section className="card">
          <h2>{t('receipts')}</h2>
          <ul className="list">
            {data.receipts.map((r) => (
              <li key={r.id} className="row spread">
                <Link to={`/r/${r.id}`}>
                  {r.work} · {r.worker}
                </Link>
                <span>
                  {rupees(r.amount)} {r.guarantee && <span className="badge ok">{t('guarantee')}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
