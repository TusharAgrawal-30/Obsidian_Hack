import { type Issue, type Mark, type PassView, type WorkerCard } from '../api.ts';
import { useLoad } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { day, HalfLife, MarkChip, PassBadge } from '../setu.tsx';
import { ErrorLine, Link, Qr, Spinner, tradeIcon } from '../ui.tsx';

type PulseData = {
  card: {
    id: string;
    worker: string;
    trade: string;
    task: string;
    steps: { id: string; label: string; mark: Mark }[];
    witness: { name: string; role: string } | null;
    issuedAt: string;
  } | null;
  cardStatus: string;
  demoIssuer: boolean;
  issuerKeyFingerprint: string | null;
  link: string | null;
  worker: WorkerCard | null;
  pass: PassView | null;
  poorStreak: number;
  reports: { job: string; rating: 'good' | 'poor'; reason: string; at: string; by: string }[];
  proofs: { receiptId: string; issue: Issue; at: number; cameBack: boolean; witness: string; marks: Mark[]; guaranteeUntil: number }[];
};

// Public: one HunarPass card, two kinds of proof. What an assessor saw once, and what customers have seen since.
export function Pulse({ id }: { id: string }) {
  const { t, pick, lang } = useT();
  const { data, error } = useLoad<PulseData>(`/pulse/${id}`);
  if (error) return <ErrorLine code={error} />;
  if (!data) return <Spinner />;
  const { card, pass } = data;
  const good = data.cardStatus === 'valid';
  const badText = ['card_changed', 'card_deleted', 'card_not_found', 'card_unreadable', 'issuer_unreachable'].includes(data.cardStatus)
    ? t(`err_${data.cardStatus}` as Parameters<typeof t>[0])
    : t('card_bad');
  const now = Date.now();
  return (
    <section className="sheet pulse">
      <div className={`verdict ${good ? 'good' : 'bad'}`} role="status">
        {good ? `✓ ${t('card_valid')}` : data.cardStatus === 'revoked' ? `✕ ${t('pass_revoked')}` : `✕ ${badText}`}
      </div>
      <h1>{t('pulse_title')}</h1>
      {data.worker && (
        <p>
          <Link to={`/k/${data.worker.id}`}>
            <strong>{data.worker.name}</strong>
          </Link>{' '}
          {data.worker.trades.map(tradeIcon).join(' ')}
        </p>
      )}
      {pass && <PassBadge pass={pass} />}

      <div className="pulse-cols">
        <div className="card flat">
          <h2>🎓 {t('test_day')}</h2>
          {card ? (
            <>
              <p>
                <strong>{card.task}</strong>
                <br />
                <span className="small muted">{day(card.issuedAt, lang)}</span>
              </p>
              <ul className="list">
                {card.steps.map((s) => (
                  <li key={s.id} className="row spread small">
                    <span>{s.label}</span>
                    <MarkChip mark={s.mark} by="ai" />
                  </li>
                ))}
              </ul>
              {card.witness && <p className="small muted">{t('witnessed_by', { name: card.witness.name, role: card.witness.role })}</p>}
            </>
          ) : (
            <p className="muted">{badText}</p>
          )}
        </div>

        <div className="card flat">
          <h2>🔧 {t('field_life')}</h2>
          {pass ? (
            <>
              <p className="small">
                {t('held', { n: pass.held })} · {t('came_back_n', { n: pass.cameBack })} · {t('pending_n', { n: pass.pending })}
                {pass.stepsShown > 0 && <> · {t('steps_done', { p: Math.round((pass.stepsDone / pass.stepsShown) * 100) })}</>}
              </p>
              {(pass.status === 'live' || pass.status === 'test_only') && <HalfLife pass={pass} />}
            </>
          ) : null}
          <ul className="list">
            {data.proofs.map((p) => (
              <li key={p.receiptId}>
                <div className="row spread small">
                  <Link to={`/r/${p.receiptId}`}>{pick(p.issue)}</Link>
                  <span className="muted">{day(p.at, lang)}</span>
                </div>
                <div className="row small" style={{ gap: 4 }}>
                  {p.cameBack ? (
                    <span className="badge bad">↺ {t('report_poor')}</span>
                  ) : p.guaranteeUntil > now ? (
                    <span className="badge wait">🛡 {day(p.guaranteeUntil, lang)}</span>
                  ) : (
                    <span className="badge ok">✓ {t('report_good')}</span>
                  )}
                  <span className="marks" aria-label={p.marks.join(', ')}>
                    {p.marks.map((m, i) => (
                      <i key={i} className={`m ${m}`} />
                    ))}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <section className="card flat">
        <h2>📤 {t('as_reports')}</h2>
        {data.reports.length ? (
          <>
            <p className="small">
              <span className="badge ok">✓ {data.reports.filter((r) => r.rating === 'good').length}</span>
              <span className="badge bad">↺ {data.reports.filter((r) => r.rating === 'poor').length}</span>
            </p>
            <pre className="json">{JSON.stringify(data.reports.slice(-3), null, 2)}</pre>
          </>
        ) : (
          <p className="muted small">{t('no_reports')}</p>
        )}
      </section>

      <Qr path={`/p/${id}`} label={t('open_pulse')} />
      {data.issuerKeyFingerprint && (
        <p className="hint center">
          HunarPass {t('key')}: <code>{data.issuerKeyFingerprint}</code>
        </p>
      )}
      {data.demoIssuer ? (
        <p className="hint center">{t('demo_issuer')}</p>
      ) : (
        data.link && (
          <p className="center">
            <a href={data.link} target="_blank" rel="noreferrer">
              {t('open_on_hunarpass')} ↗
            </a>
          </p>
        )
      )}
    </section>
  );
}
