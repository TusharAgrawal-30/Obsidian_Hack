import { type Mark } from '../api.ts';
import { useLoad, useSetup } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { day } from '../setu.tsx';
import { ErrorLine, Link, Qr, Spinner } from '../ui.tsx';

type ReferralData = {
  payload: {
    id: string;
    worker: { id: string; name: string };
    rubricId: string;
    task: string;
    proofs: { receiptId: string; issueId: string; issuedAt: string; witness: string; marks: Mark[] }[];
    demand: { jobs30d: number; liveCardsNearby: number; radiusKm: number };
    issuedAt: string;
    expiresAt: string;
  };
  status: 'valid' | 'invalid_signature';
  expired: boolean;
  keyFingerprint: string;
};

// From HunarGo to HunarPass: field work that has earned a place at the test.
export function Referral({ id }: { id: string }) {
  const { t, pick, lang } = useT();
  const setup = useSetup();
  const { data, error } = useLoad<ReferralData>(`/referrals/${id}`);
  if (error) return <ErrorLine code={error} />;
  if (!data) return <Spinner />;
  const p = data.payload;
  const good = data.status === 'valid' && !data.expired;
  const rubric = setup?.setu.rubrics.find((r) => r.id === p.rubricId);
  const task = rubric ? pick({ en: rubric.task, hi: rubric.taskHi }) : p.task;
  return (
    <section className="sheet">
      <div className={`verdict ${good ? 'good' : 'bad'}`} role="status">
        {data.status !== 'valid' ? `✕ ${t('invalid')}` : data.expired ? `✕ ${day(p.expiresAt, lang)}` : `✓ ${t('valid')}`}
      </div>
      <h1>🎟 {t('referral_page')}</h1>
      <p>
        {t('referral_for', { name: p.worker.name, task })}
      </p>
      <h2>{t('referral_proofs')}</h2>
      <ul className="list">
        {p.proofs.map((x) => {
          const issue = setup?.catalog.issues.find((i) => i.id === x.issueId);
          return (
            <li key={x.receiptId}>
              <div className="row spread small">
                <Link to={`/r/${x.receiptId}`}>{issue ? pick(issue) : x.issueId}</Link>
                <span className="muted">{day(x.issuedAt, lang)}</span>
              </div>
              <div className="row small" style={{ gap: 6 }}>
                <span className="badge ok">✓ {x.witness === 'on_site' ? t('witness_on_site') : t('witness_confirmed')}</span>
                <span className="marks" aria-label={x.marks.join(', ')}>
                  {x.marks.map((m, i) => (
                    <i key={i} className={`m ${m}`} />
                  ))}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="small">📈 {t('demand', { jobs: p.demand.jobs30d, km: p.demand.radiusKm, cards: p.demand.liveCardsNearby })}</p>
      <p className="hint">{t('referral_note')}</p>
      {setup?.setu.hunarpassUrl && data.status === 'valid' && !data.expired && (
        <a className="button go block" href={`${setup.setu.hunarpassUrl}/g/${id}`}>
          {t('referral_to_pass')} →
        </a>
      )}
      <Qr path={`/f/${id}`} label={t('referral_page')} />
      <p className="hint center">
        HunarGo {t('key')}: <code>{data.keyFingerprint}</code> · {day(p.expiresAt, lang)}
      </p>
    </section>
  );
}
