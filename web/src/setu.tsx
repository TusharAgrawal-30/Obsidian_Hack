// Setu: HunarPass's view of HunarGo, the repair app where workers carry their cards.
// The card page gains the card's life after the test; assessors can open a test from a HunarGo referral.
import './setu.css';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorCode, ID_LABEL, type IdType, type Me, type Setup } from './api.ts';
import { go } from './nav.ts';

type Lang = 'en' | 'hi';

type FieldRecord = {
  status: 'live' | 'test_only' | 'fading' | 'under_review' | 'revoked';
  proofs: number;
  held: number;
  cameBack: number;
  pending: number;
  stepsDone: number;
  stepsShown: number;
  lastProvenAt: string;
  reports: { job: string; rating: 'good' | 'poor'; reason: string; at: number; by: string }[];
  checkedAt: string;
};

type FieldAnswer =
  | { connected: false }
  | { connected: true; linked: false; linkUrl: string }
  | { connected: true; linked: true; status: 'valid'; field: FieldRecord; poorRun: number; needsReview: boolean; keyFingerprint: string; pulseUrl: string }
  | { connected: true; linked: true; status: 'malformed' | 'invalid_signature' | 'wrong_card'; keyFingerprint: string; pulseUrl: string };

type ReferralAnswer = {
  status: 'valid' | 'malformed' | 'invalid_signature' | 'wrong_referral' | 'expired' | 'unknown_task' | 'not_enough_jobs';
  referral: {
    id: string;
    worker: { name: string };
    rubricId: string;
    task: string;
    proofs: { receiptId: string; issueId: string; issuedAt: string; witness: string; marks: ('done' | 'not_done' | 'cant_tell')[] }[];
    demand: { jobs30d: number; liveCardsNearby: number; radiusKm: number };
    issuedAt: string;
    expiresAt: string;
  } | null;
  cleanJobs: number;
  keyFingerprint: string;
  referralUrl: string;
};

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api/setu${path}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(body.error ?? res.status)), { code: String(body.error ?? res.status) });
  return body as T;
}

// The card page keeps its own language switch; this follows whatever it set on <html lang>.
function useDocLang(): Lang {
  const read = (): Lang => (document.documentElement.lang === 'hi' ? 'hi' : 'en');
  const [lang, setLang] = useState<Lang>(read);
  useEffect(() => {
    const watch = new MutationObserver(() => setLang(read()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    return () => watch.disconnect();
  }, []);
  return lang;
}

export function useHunarGo(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    get<{ hunargoUrl: string | null }>('/').then((s) => setUrl(s.hunargoUrl), () => setUrl(null));
  }, []);
  return url;
}

const day = (d: string | number, lang: Lang) =>
  new Date(d).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

const FIELD_TEXT = {
  en: {
    heading: 'Since the test',
    from: 'Real repair jobs on HunarGo, each signed by the customer on their own phone.',
    live: 'Working with this skill now',
    test_only: 'No field jobs yet',
    fading: 'No proof for six months',
    under_review: 'Needs an assessor to look',
    revoked: 'Withdrawn',
    jobs: 'Jobs with photo proof',
    held: 'Held the 30-day guarantee',
    back: 'Came back',
    steps: 'Steps shown done',
    last: 'Last proven',
    review: 'The last {n} jobs came back. By HunarPass rules, an assessor should review this card.',
    signed: 'Signed by HunarGo, key {fp}, checked by HunarPass just now.',
    every: 'See every job',
    bad: 'HunarGo sent a field record that does not check out ({why}). It is not shown.',
    notLinked: 'This worker has not added the card to HunarGo yet.',
    take: 'Find repair work with this card',
    down: 'HunarGo could not be reached, so the jobs since the test are not shown.',
  },
  hi: {
    heading: 'टेस्ट के बाद',
    from: 'HunarGo पर असली मरम्मत के काम, हर एक ग्राहक ने अपने फ़ोन पर पक्का किया।',
    live: 'इस हुनर से अभी काम कर रहे हैं',
    test_only: 'अभी कोई काम नहीं',
    fading: 'छह महीने से कोई सबूत नहीं',
    under_review: 'जाँचकर्ता को देखना चाहिए',
    revoked: 'वापस लिया गया',
    jobs: 'फ़ोटो सबूत वाले काम',
    held: '30 दिन की गारंटी टिकी',
    back: 'वापस आया',
    steps: 'कदम पूरे दिखे',
    last: 'आखिरी सबूत',
    review: 'आखिरी {n} काम वापस आए। HunarPass के नियम से जाँचकर्ता को यह कार्ड देखना चाहिए।',
    signed: 'HunarGo का हस्ताक्षर, कुंजी {fp}, HunarPass ने अभी जाँचा।',
    every: 'हर काम देखें',
    bad: 'HunarGo का भेजा रिकॉर्ड जाँच में सही नहीं निकला ({why})। इसलिए नहीं दिखाया।',
    notLinked: 'इस कारीगर ने अभी कार्ड HunarGo में नहीं जोड़ा है।',
    take: 'इस कार्ड से मरम्मत का काम पाएँ',
    down: 'HunarGo से संपर्क नहीं हुआ, इसलिए टेस्ट के बाद के काम नहीं दिखे।',
  },
};

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

// Under the public card: what the worker has done with this skill since the test day.
export function FieldStrip({ credentialId }: { credentialId: string }) {
  const lang = useDocLang();
  const t = FIELD_TEXT[lang];
  const [data, setData] = useState<FieldAnswer | null>(null);
  const [down, setDown] = useState(false);
  useEffect(() => {
    get<FieldAnswer>(`/field/${credentialId}`).then(setData, (e: { code?: string }) => setDown(e.code === 'hunargo_unreachable'));
  }, [credentialId]);

  if (down) return <p className="setu-strip setu-quiet">{t.down}</p>;
  if (!data || !data.connected) return null;
  if (!data.linked) {
    return (
      <aside className="setu-strip">
        <p className="setu-label">{t.heading}</p>
        <p>{t.notLinked}</p>
        <a className="setu-go" href={data.linkUrl}>
          {t.take} <span aria-hidden>→</span>
        </a>
      </aside>
    );
  }
  if (data.status !== 'valid') {
    return (
      <aside className="setu-strip setu-bad" role="status">
        <p>{fill(t.bad, { why: data.status.replace(/_/g, ' ') })}</p>
      </aside>
    );
  }
  const f = data.field;
  const tone = f.status === 'live' ? 'ok' : f.status === 'under_review' || f.status === 'revoked' || data.needsReview ? 'warn' : 'quiet';
  return (
    <aside className={`setu-strip setu-${tone}`} aria-labelledby="setu-heading">
      <div className="setu-head">
        <p className="setu-label" id="setu-heading">
          {t.heading}
        </p>
        <p className="setu-state">{data.needsReview && f.status !== 'revoked' ? t.under_review : t[f.status]}</p>
      </div>
      <p className="setu-from">{t.from}</p>
      <dl className="setu-facts">
        <div>
          <dt>{t.jobs}</dt>
          <dd>{f.proofs}</dd>
        </div>
        <div>
          <dt>{t.held}</dt>
          <dd>{f.held}</dd>
        </div>
        <div>
          <dt>{t.back}</dt>
          <dd>{f.cameBack}</dd>
        </div>
        {f.stepsShown > 0 && (
          <div>
            <dt>{t.steps}</dt>
            <dd>{Math.round((f.stepsDone / f.stepsShown) * 100)}%</dd>
          </div>
        )}
        <div>
          <dt>{t.last}</dt>
          <dd>{day(f.lastProvenAt, lang)}</dd>
        </div>
      </dl>
      {data.needsReview && <p className="setu-review">{fill(t.review, { n: data.poorRun })}</p>}
      <p className="setu-sig">{fill(t.signed, { fp: data.keyFingerprint })}</p>
      <a className="setu-go" href={data.pulseUrl}>
        {t.every} <span aria-hidden>→</span>
      </a>
    </aside>
  );
}

const REFERRAL_PROBLEM: Record<Exclude<ReferralAnswer['status'], 'valid'>, string> = {
  malformed: 'HunarGo sent something that is not a referral.',
  invalid_signature: 'The referral was changed after HunarGo signed it. Do not open a test from it.',
  wrong_referral: 'HunarGo answered with a different referral.',
  expired: 'This referral has expired. The worker can ask HunarGo for a new one.',
  unknown_task: 'This referral is for a task HunarPass does not test.',
  not_enough_jobs: 'Fewer than three of the jobs in this referral count: each needs the customer on site and no step marked not done.',
};

const MARK = { done: '✓', not_done: '✕', cant_tell: '?' } as const;

// /g/:id. An assessor opens a HunarGo referral, sees what HunarPass checked, and starts the test from it.
export function ReferralPage({ referralId }: { referralId: string }) {
  const [data, setData] = useState<ReferralAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null | 'out'>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    get<ReferralAnswer>(`/referral/${referralId}`).then(setData, (e: { code?: string }) =>
      setProblem(e.code === 'hunargo_unreachable' ? 'HunarGo could not be reached. Try again in a minute.' : 'No HunarGo referral has this link.'),
    );
    api.me().then(setMe, () => setMe('out'));
    api.setup().then(setSetup, () => setSetup(null));
  }, [referralId]);

  if (problem) return <p className="page-note error">{problem}</p>;
  if (!data) return <p className="page-note">Checking the referral with HunarGo…</p>;
  const r = data.referral;

  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!r) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.createSession({
        workerName: String(f.get('workerName')),
        batch: 'HunarGo referral',
        rubricId: r.rubricId,
        consent: f.get('consent') === 'on',
        idSeen: String(f.get('idSeen')) as IdType,
        requestId: null,
      });
      go(`/s/${id}`);
    } catch (err) {
      setError(errorCode(err) === 'sign_in' ? 'Your sign-in ran out. Sign in again, then come back to this link.' : 'Could not open the session. Check every field.');
      setBusy(false);
    }
  }

  return (
    <section className="sheet narrow setu-referral">
      <p className="setu-label">Referral from HunarGo</p>
      <h1>{r ? `${r.worker.name}: ${r.task}` : 'This referral cannot be used'}</h1>

      <div className={`verdict ${data.status === 'valid' ? 'valid' : 'invalid'}`}>
        <p className="verdict-title">{data.status === 'valid' ? 'Checked by HunarPass' : 'Not accepted'}</p>
        <p>
          {data.status === 'valid'
            ? `HunarGo's signature is correct (key ${data.keyFingerprint}), it has not expired, and ${data.cleanJobs} of its jobs had the customer on site with no step marked not done.`
            : REFERRAL_PROBLEM[data.status]}
        </p>
      </div>

      {r && (
        <>
          <p className="lede">
            HunarGo customers signed for these jobs on their own phones. The worker photographed each step of this task before closing up.
            This earns a test, not a card: the test decides.
          </p>
          <ol className="setu-proofs">
            {r.proofs.map((p) => (
              <li key={p.receiptId}>
                <span>{p.issueId.replace(/_/g, ' ')}</span>
                <span className="muted">{day(p.issuedAt, 'en')}</span>
                <span className="setu-marks" aria-label={p.marks.join(', ')}>
                  {p.marks.map((m, i) => (
                    <b key={i} className={`m-${m}`}>
                      {MARK[m]}
                    </b>
                  ))}
                </span>
              </li>
            ))}
          </ol>
          <p className="muted">
            Demand near this worker: {r.demand.jobs30d} jobs of this kind within {r.demand.radiusKm} km in 30 days, served by{' '}
            {r.demand.liveCardsNearby} live card holders.
          </p>
        </>
      )}

      {r && data.status === 'valid' && me === 'out' && (
        <p className="setu-signin">
          Sign in as an assessor to open a test from this referral.{' '}
          <a href="/" onClick={(e) => (e.preventDefault(), go('/'))}>
            Sign in
          </a>
          , then open this link again.
        </p>
      )}

      {r && data.status === 'valid' && me && me !== 'out' && setup && (
        <form className="form" onSubmit={start}>
          <label>
            Worker's full name, as on the photo ID
            <input name="workerName" required maxLength={80} autoComplete="off" defaultValue={r.worker.name} />
            <small>HunarGo shares only the first name and last initial. Type the full name from the ID.</small>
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
          </label>
          <p className="witness-line">
            Witness: <strong>{me.member.name}</strong>, {me.member.role}, {me.org.name}
          </p>
          <label className="check">
            <input type="checkbox" name="consent" />
            <span>The worker agrees that anyone who scans the card can watch the full video, face included.</span>
          </label>
          {error && <p className="error">{error}</p>}
          <button type="submit" className="primary" disabled={busy}>
            Start the test
          </button>
        </form>
      )}

      <p className="muted setu-sig">
        <a href={data.referralUrl}>Open the referral on HunarGo</a>
      </p>
    </section>
  );
}
