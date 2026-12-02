import { useRef, useState } from 'react';
import { api, errorText, rupees, type Issue, type JobView, type PassView, type Point, type Setup, type WorkerCard } from '../api.ts';
import { announce, DEMO_CENTER, locate } from '../device.ts';
import { usePoll, useMe, useSetup } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { go } from '../nav.ts';
import { IssuePicker, PhotoPick } from '../pickers.tsx';
import { SetuPanel, XrayChecklist, PassBadge } from '../setu.tsx';
import { CopyLink, Countdown, ErrorLine, IssueLine, Link, Qr, Spinner, tradeIcon } from '../ui.tsx';

type HomeData = {
  worker: WorkerCard & { fullName: string; upi: string | null; online: boolean; at: Point; passes: PassView[] };
  earnedToday: number;
  jobsToday: number;
  totalJobs: number;
  pings: JobView[];
  active: JobView[];
  receipts: {
    id: string;
    work: string;
    issueId: string;
    amount: number;
    payment: 'now' | 'later';
    receivedAt: number | null;
    workerSays: 'good' | 'poor' | null;
    witness: string;
    at: number;
    customer: string;
  }[];
};

export function Worker() {
  const me = useMe();
  const setup = useSetup();
  if (me.error) return <ErrorLine code={me.error} />;
  if (!me.data || !setup) return <Spinner />;
  if (!me.data.worker) return <Auth setup={setup} onDone={me.reload} />;
  return <Dashboard setup={setup} onLogout={me.reload} />;
}

// ---------- login / join ----------

function Auth({ setup, onDone }: { setup: Setup; onDone: () => void }) {
  const { t, pick } = useT();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [name, setName] = useState('');
  const [upi, setUpi] = useState('');
  const [trades, setTrades] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await api('POST', '/worker/login', { phone, pin });
      else {
        const { at } = await locate();
        await api('POST', '/worker/signup', { name, phone, pin, trades, upi, at });
      }
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sheet" onSubmit={submit}>
      <h1>{mode === 'login' ? t('login') : t('join')}</h1>
      {mode === 'signup' && (
        <>
          <label htmlFor="name">{t('your_name')}</label>
          <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </>
      )}
      <label htmlFor="phone">{t('phone')}</label>
      <input id="phone" type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      <label htmlFor="pin">{t('pin')}</label>
      <input
        id="pin"
        type="password"
        inputMode="numeric"
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        pattern="\d{4,6}"
        value={pin}
        onChange={(e) => setPin(e.target.value)}
        required
      />
      {mode === 'signup' && (
        <>
          <div className="label">{t('trades')}</div>
          <div className="chips">
            {setup.catalog.trades.map((tr) => (
              <button
                key={tr.id}
                type="button"
                className="chip"
                aria-pressed={trades.includes(tr.id)}
                onClick={() => setTrades((x) => (x.includes(tr.id) ? x.filter((y) => y !== tr.id) : [...x, tr.id]))}
              >
                {tradeIcon(tr.id)} {pick(tr)}
              </button>
            ))}
          </div>
          <label htmlFor="upi">{t('upi')}</label>
          <input id="upi" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis" autoCapitalize="none" />
          <p className="hint">{t('upi_hint')}</p>
          <p className="hint">{t('location_used')}</p>
        </>
      )}
      <ErrorLine code={error} />
      <button className="primary block huge" disabled={busy || (mode === 'signup' && trades.length === 0)}>
        {mode === 'login' ? t('login') : t('join')}
      </button>
      <button type="button" className="ghost block" style={{ marginTop: 10 }} onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? t('signup') : t('have_account')}
      </button>
      {mode === 'login' && <p className="hint center">Demo: 9800000001 · PIN 1234</p>}
    </form>
  );
}

// ---------- the worker's day ----------

function Dashboard({ setup, onLogout }: { setup: Setup; onLogout: () => void }) {
  const { t, lang, pick } = useT();
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [walkin, setWalkin] = useState(false);
  const heard = useRef(new Set<string>());

  const load = async () => {
    try {
      const d = await api<HomeData>('GET', '/worker/home');
      setData(d);
      setError(null);
      for (const p of d.pings) {
        if (heard.current.has(p.id)) continue;
        heard.current.add(p.id);
        announce(
          t('ping_say', { work: pick(p.issue), km: p.distanceKm ?? '?', min: p.issue.min, max: p.issue.max }),
          lang,
        );
      }
    } catch (e) {
      const code = errorText(e);
      if (code === 'sign_in') onLogout();
      else setError(code);
    }
  };
  usePoll(load, 2000, [lang]);

  if (!data) return error ? <ErrorLine code={error} /> : <Spinner />;
  const w = data.worker;

  const setOnline = async (online: boolean) => {
    // A tap is a user gesture: lets the phone speak pings later.
    if (online && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    const { at } = online ? await locate(4000) : { at: undefined };
    await api('POST', '/worker/status', { online, at });
    await load();
  };

  if (walkin) return <WalkIn setup={setup} trades={w.trades} onClose={() => (setWalkin(false), void load())} />;

  const pings = data.pings.filter((p) => !skipped.includes(p.id));
  return (
    <>
      <section className="card ink">
        <div className="row spread">
          <div>
            <div className="muted small">{w.fullName}</div>
            <div className="muted small">{t('earned_today')}</div>
            <div className="stat">{rupees(data.earnedToday)}</div>
            <div className="muted small">
              {t('jobs_today', { n: data.jobsToday })} · {t('total_jobs', { n: data.totalJobs })}
            </div>
          </div>
          <div className="center">
            {w.rating !== null && <div className="stat">★{w.rating.toFixed(1)}</div>}
            {w.verified && <span className="badge ok">✓ {t('skill_passed')}</span>}
          </div>
        </div>
        {w.passes.map((x) => (
          <PassBadge key={x.credentialId} pass={x} />
        ))}
      </section>

      <button className={`toggle ${w.online ? 'on' : 'off'}`} onClick={() => setOnline(!w.online)} aria-pressed={w.online}>
        <span className="dot" /> {w.online ? t('online') : t('offline')}
      </button>
      <ErrorLine code={error} />

      {pings.map((p) => (
        <PingCard key={p.id} job={p} onSkip={() => setSkipped((s) => [...s, p.id])} onTaken={load} />
      ))}

      {data.active.map((j) => (
        <ActiveJob key={j.id} job={j} onChange={load} />
      ))}

      {!pings.length && !data.active.length && (
        <p className="muted center" style={{ margin: '18px 0' }}>
          {w.online ? t('waiting_ping') : t('offline_note')}
        </p>
      )}

      <button className="warn block huge" onClick={() => setWalkin(true)}>
        + {t('new_walkin')}
      </button>
      <p className="hint center">{t('new_walkin_sub')}</p>

      <section className="card">
        <div className="row spread">
          <h2>{t('recent')}</h2>
          <Link to={`/k/${w.id}`}>{t('my_khata')} →</Link>
        </div>
        <ul className="list">
          {data.receipts.map((r) => (
            <ReceiptRow key={r.id} r={r} setup={setup} onChange={load} />
          ))}
        </ul>
      </section>

      <SetuPanel setup={setup} onChange={load} />

      <KamaiCard periods={setup.periods} />

      <button
        className="ghost block"
        onClick={async () => {
          await api('POST', '/logout?who=worker');
          onLogout();
        }}
      >
        {t('logout')}
      </button>
    </>
  );
}

function PingCard({ job, onSkip, onTaken }: { job: JobView; onSkip: () => void; onTaken: () => void }) {
  const { t, pick } = useT();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = job.payer;
  return (
    <section className="card alert" aria-live="assertive">
      <h2>🔔 {t('ping_title')}</h2>
      <IssueLine issue={job.issue} />
      <p>
        <strong>{t('km_away', { km: job.distanceKm ?? '?' })}</strong>
        {job.customer && <> · {job.customer.name}</>}
      </p>
      {job.diagnosis && <p className="muted small">AI: {pick({ en: job.diagnosis.note, hi: job.diagnosis.noteHi })}</p>}
      <p className="small">
        {t('bring')}: {pick({ en: job.issue.parts, hi: job.issue.partsHi })}
      </p>
      {p && (
        <p className={`small ${p.flagged ? 'error' : ''}`}>
          {p.flagged ? `⚠ ${t('payer_warn')}` : p.jobs ? `✓ ${t('payer_ok', { n: p.paidOnTime, total: p.jobs })}` : t('payer_new')}
        </p>
      )}
      {job.problemPhoto && <img className="after-photo" src={`/api/jobs/${job.id}/photo/problem`} alt="" />}
      {job.pingEndsIn !== null && job.pingEndsIn !== undefined && <Countdown ms={job.pingEndsIn} />}
      <ErrorLine code={error} />
      <div className="grid2">
        <button className="ghost" onClick={onSkip}>
          {t('skip')}
        </button>
        <button
          className="go huge"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api('POST', `/jobs/${job.id}/accept`);
              onTaken();
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('accept')}
        </button>
      </div>
    </section>
  );
}

function ActiveJob({ job, onChange }: { job: JobView; onChange: () => void }) {
  const { t } = useT();
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [amount, setAmount] = useState(job.amount ? String(job.amount) : job.kind === 'callback' ? '0' : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChange();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const at = job.at ?? DEMO_CENTER;
  const xrayLeft = job.xray?.required ? job.xray.steps.filter((s) => !s.shot).length : 0;
  return (
    <section className="card">
      <div className="row spread">
        <h2>{t('active_job')}</h2>
        {job.kind === 'callback' && <span className="badge wait">{t('guarantee')}</span>}
      </div>
      <IssueLine issue={job.issue} />
      {job.customer && <p>{job.customer.name}</p>}
      {job.address && <p className="muted">📍 {job.address}</p>}
      {job.note && <p className="small">“{job.note}”</p>}
      {job.issue.pass?.gated && <p className="small ok-text">🪪 {t('gated_note')}</p>}

      {job.status === 'assigned' && (
        <>
          <div className="grid2">
            <a className="button secondary" href={`https://www.google.com/maps/dir/?api=1&destination=${at.lat},${at.lng}`} target="_blank" rel="noreferrer">
              🧭 {t('go_to')}
            </a>
            {job.customer?.phone ? (
              <a className="button secondary" href={`tel:+91${job.customer.phone}`}>
                📞 {t('call')}
              </a>
            ) : (
              <span />
            )}
          </div>
          <label htmlFor={`code-${job.id}`}>{t('enter_code')}</label>
          <input
            id={`code-${job.id}`}
            className="code-input"
            inputMode="numeric"
            maxLength={4}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <ErrorLine code={error} />
          <button
            className="primary block huge"
            style={{ marginTop: 10 }}
            disabled={busy || code.length !== 4}
            onClick={() => run(async () => api('POST', `/jobs/${job.id}/arrive`, { code, at: (await locate(4000)).at }))}
          >
            {t('start_work')}
          </button>
        </>
      )}

      {job.status === 'arrived' && (
        <>
          <XrayChecklist job={job} onChange={onChange} />
          <div className="label">{t('after_photo')}</div>
          <PhotoPick label={photo ? t('retake_photo') : t('take_photo')} photo={photo} onPhoto={setPhoto} />
          <label htmlFor={`amt-${job.id}`}>{t('final_amount')}</label>
          <input id={`amt-${job.id}`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
          <p className="hint">{t('price_band', { min: rupees(job.issue.min), max: rupees(job.issue.max) })}</p>
          <ErrorLine code={error} />
          <button
            className="go block huge"
            disabled={busy || amount === '' || xrayLeft > 0}
            onClick={() =>
              run(async () => {
                if (photo) await api('POST', `/jobs/${job.id}/photo/after`, undefined, photo);
                await api('POST', `/jobs/${job.id}/finish`, { amount: Number(amount), at: (await locate(4000)).at });
              })
            }
          >
            ✓ {t('finish')}
          </button>
        </>
      )}

      {job.status === 'awaiting_confirm' && job.confirmPath && <ShowQr path={job.confirmPath} amount={job.amount} />}
    </section>
  );
}

function ShowQr({ path, amount }: { path: string; amount: number | null }) {
  const { t } = useT();
  return (
    <div className="center stack">
      {amount !== null && <div className="price">{rupees(amount)}</div>}
      <p>
        <strong>{t('waiting_confirm')}</strong>
      </p>
      <Qr path={path} label={t('show_qr')} />
      <p className="hint">{t('or_share')}</p>
      <CopyLink path={path} />
    </div>
  );
}

// "Naya kaam": a job found anywhere, turned into a receipt the customer signs.
function WalkIn({ setup, trades, onClose }: { setup: Setup; trades: string[]; onClose: () => void }) {
  const { t } = useT();
  const [issue, setIssue] = useState<Issue | null>(null);
  const [amount, setAmount] = useState('');
  const [job, setJob] = useState<{ id: string; confirmPath: string } | null>(null);
  const [status, setStatus] = useState<JobView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  usePoll(
    async () => {
      if (!job) return;
      try {
        setStatus(await api<JobView>('GET', `/jobs/${job.id}`));
      } catch {
        /* keep last */
      }
    },
    2000,
    [job?.id],
  );

  if (job) {
    const done = status?.status === 'completed' && status.receiptId;
    return (
      <section className="sheet">
        <IssueLine issue={issue!} />
        {done ? (
          <div className="center stack">
            <p className="ok-line">✓ {t('done_receipt')}</p>
            <button className="go block huge" onClick={() => go(`/r/${status.receiptId}`)}>
              {t('open_receipt')}
            </button>
            <button className="ghost block" onClick={onClose}>
              {t('back')}
            </button>
          </div>
        ) : (
          <>
            <ShowQr path={job.confirmPath} amount={Number(amount)} />
            <button
              className="danger block"
              style={{ marginTop: 14 }}
              onClick={async () => {
                await api('POST', `/jobs/${job.id}/cancel`).catch(() => {});
                onClose();
              }}
            >
              {t('cancel')}
            </button>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="sheet">
      <h1>{t('new_walkin')}</h1>
      <div className="label">{t('work_type')}</div>
      <IssuePicker setup={setup} value={issue?.id ?? null} onChange={setIssue} trades={trades} />
      {issue && <p className="hint">{t('price_band', { min: rupees(issue.min), max: rupees(issue.max) })}</p>}
      <label htmlFor="walkin-amt">{t('amount')}</label>
      <input id="walkin-amt" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
      <ErrorLine code={error} />
      <div className="grid2" style={{ marginTop: 14 }}>
        <button className="ghost" onClick={onClose}>
          {t('back')}
        </button>
        <button
          className="primary"
          disabled={busy || !issue || !amount}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const { at } = await locate(4000);
              setJob(await api('POST', '/worker/walkin', { issueId: issue!.id, amount: Number(amount), at }));
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('create_qr')}
        </button>
      </div>
    </section>
  );
}

function ReceiptRow({ r, setup, onChange }: { r: HomeData['receipts'][number]; setup: Setup; onChange: () => void }) {
  const { t, pick } = useT();
  const issue = setup.catalog.issues.find((i) => i.id === r.issueId);
  const unpaid = r.payment === 'later' && !r.receivedAt;
  return (
    <li>
      <div className="row spread">
        <Link to={`/r/${r.id}`}>{issue ? pick(issue) : r.work}</Link>
        <strong>{rupees(r.amount)}</strong>
      </div>
      <div className="row spread small muted">
        <span>
          {r.customer} · {new Date(r.at).toLocaleDateString()}
        </span>
        {unpaid ? <span className="badge wait">{t('pending_pay')}</span> : <span className="badge ok">✓</span>}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        {unpaid && (
          <button className="go small" onClick={() => api('POST', `/receipts/${r.id}/received`).then(onChange, () => {})}>
            {t('money_got')}
          </button>
        )}
        {r.workerSays ? (
          <span className="small muted">{t('rated', { r: t(r.workerSays) })}</span>
        ) : (
          <>
            <span className="small">{t('rate_customer')}</span>
            <button className="ghost small" onClick={() => api('POST', `/receipts/${r.id}/worker-says`, { says: 'good' }).then(onChange, () => {})}>
              👍 {t('good')}
            </button>
            <button className="ghost small" onClick={() => api('POST', `/receipts/${r.id}/worker-says`, { says: 'poor' }).then(onChange, () => {})}>
              👎 {t('poor')}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function KamaiCard({ periods }: { periods: number[] }) {
  const { t } = useT();
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card">
      <h2>{t('kamai_title')}</h2>
      <p className="small muted">{t('kamai_sub')}</p>
      <div className="seg">
        {periods.map((m) => (
          <button
            key={m}
            className="secondary"
            onClick={async () => {
              try {
                const r = await api<{ path: string }>('POST', '/worker/kamai', { months: m });
                go(r.path);
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            {t('months', { n: m })}
          </button>
        ))}
      </div>
      <ErrorLine code={error} />
    </section>
  );
}
