import { type Issue, type WorkerCard } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { PassBadge } from '../setu.tsx';
import { ErrorLine, Link, Qr, Spinner, Stars, tradeIcon } from '../ui.tsx';

type KhataData = {
  worker: WorkerCard;
  jobs: number;
  onSite: number;
  areas: number;
  nearby: number | null;
  byIssue: { issue: Issue; jobs: number }[];
  recent: { id: string; work: string; issueId: string; witness: string; stars: number | null; at: string }[];
};

// The worker's own record: every line is a job a customer confirmed on their own phone.
export function Khata({ id }: { id: string }) {
  const { t, pick, lang } = useT();
  const { data, error } = useLoad<KhataData>(`/khata/${id}`);
  if (error) return <ErrorLine code={error} />;
  if (!data) return <Spinner />;
  const w = data.worker;
  const top = data.byIssue[0]?.jobs ?? 1;
  return (
    <>
      <section className="card ink">
        <div className="muted small">{t('khata')}</div>
        <h1>
          {w.name} {w.trades.map(tradeIcon).join(' ')}
        </h1>
        {w.verified && <span className="badge ok">✓ {t('skill_passed')} · {w.verified.by}</span>}
        {w.passes?.map((x) => <PassBadge key={x.credentialId} pass={x} />)}
        <p className="muted small" style={{ marginTop: 8 }}>
          {t('khata_sub')}
        </p>
        <p className="muted small">{t('since', { d: new Date(w.since).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' }) })}</p>
      </section>

      <section className="grid2">
        <div className="card center">
          <div className="stat">{data.jobs}</div>
          <div className="muted small">{t('verified_jobs')}</div>
        </div>
        <div className="card center">
          <div className="stat">{data.jobs ? Math.round((data.onSite / data.jobs) * 100) : 0}%</div>
          <div className="muted small">{t('on_site')}</div>
        </div>
        <div className="card center">
          <div className="stat">{w.rating !== null ? w.rating.toFixed(1) : '–'}</div>
          <div className="muted small">
            {t('rating')} ({w.ratings})
          </div>
        </div>
        <div className="card center">
          <div className="stat">{data.areas}</div>
          <div className="muted small">{t('areas')}</div>
        </div>
      </section>

      <section className="card">
        <h2>{t('work_mix')}</h2>
        <div className="bars">
          {data.byIssue.slice(0, 8).map((b) => (
            <div className="bar" key={b.issue.id}>
              <span>{pick(b.issue)}</span>
              <i style={{ width: `${(b.jobs / top) * 100}%` }} />
              <b>{b.jobs}</b>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>{t('recent')}</h2>
        <ul className="list">
          {data.recent.map((r) => (
            <li key={r.id} className="row spread">
              <span>
                <Link to={`/r/${r.id}`}>{r.work}</Link>
                <span className="muted small"> · {new Date(r.at).toLocaleDateString()}</span>
                {r.witness === 'on_site' && <span className="badge ok">{t('on_site')}</span>}
              </span>
              {r.stars !== null && <Stars value={r.stars} size="small" />}
            </li>
          ))}
        </ul>
      </section>

      <Qr path={`/k/${id}`} />
    </>
  );
}
