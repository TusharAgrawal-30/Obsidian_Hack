import { rupees } from '../api.ts';
import { useLoad, useSetup } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { ErrorLine, Link, Qr, Spinner } from '../ui.tsx';

type KamaiData = {
  payload: {
    id: string;
    worker: { id: string; name: string };
    from: string;
    to: string;
    jobs: number;
    total: number;
    onSiteShare: number;
    months: { month: string; jobs: number; total: number }[];
    trades: Record<string, number>;
    issuedAt: string;
    expiresAt: string;
  };
  status: 'valid' | 'invalid_signature';
  keyFingerprint: string;
};

// A signed income summary a worker can hand to a lender or landlord.
export function Kamai({ id }: { id: string }) {
  const { t, pick, lang } = useT();
  const setup = useSetup();
  const { data, error } = useLoad<KamaiData>(`/kamai/${id}`);
  if (error === 'expired') return <p className="error">{t('expired')}</p>;
  if (error) return <ErrorLine code={error} />;
  if (!data) return <Spinner />;
  const p = data.payload;
  const loc = lang === 'hi' ? 'hi-IN' : 'en-IN';
  const day = (iso: string) => new Date(iso).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' });
  const top = Math.max(1, ...p.months.map((m) => m.total));
  const valid = data.status === 'valid';
  return (
    <section className="sheet">
      <div className={`verdict ${valid ? 'good' : 'bad'}`} role="status">
        {valid ? `✓ ${t('valid')}` : `✕ ${t('invalid')}`}
      </div>
      <h1>{t('kamai_report')}</h1>
      <p>
        <Link to={`/k/${p.worker.id}`}>
          <strong>{p.worker.name}</strong>
        </Link>
        <br />
        <span className="muted">{t('period', { from: day(p.from), to: day(p.to) })}</span>
      </p>
      <div className="grid2">
        <div className="card flat center">
          <div className="stat">{rupees(p.total)}</div>
          <div className="muted small">{t('earned')}</div>
        </div>
        <div className="card flat center">
          <div className="stat">{p.jobs}</div>
          <div className="muted small">
            {t('verified_jobs')} · {Math.round(p.onSiteShare * 100)}% {t('on_site')}
          </div>
        </div>
      </div>
      <h2>{t('by_month')}</h2>
      <div className="bars">
        {p.months.map((m) => (
          <div className="bar" key={m.month}>
            <span>{new Date(`${m.month}-01`).toLocaleDateString(loc, { month: 'short', year: 'numeric' })}</span>
            <i style={{ width: `${(m.total / top) * 100}%` }} />
            <b>{rupees(m.total)}</b>
          </div>
        ))}
      </div>
      <h2 style={{ marginTop: 14 }}>{t('work_mix')}</h2>
      <p>
        {Object.entries(p.trades)
          .map(([trade, n]) => {
            const tr = setup?.catalog.trades.find((x) => x.id === trade);
            return `${tr ? pick(tr) : trade}: ${n}`;
          })
          .join(' · ')}
      </p>
      <Qr path={`/m/${id}`} label={t('scan_verify')} />
      <p className="hint center">
        {t('expires', { d: day(p.expiresAt) })} · {t('key')}: <code>{data.keyFingerprint}</code>
      </p>
      <div className="no-print center">
        <button className="ghost small" onClick={() => print()}>
          {t('print')}
        </button>
      </div>
    </section>
  );
}
