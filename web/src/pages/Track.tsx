import { useState } from 'react';
import { api, errorText, type JobView } from '../api.ts';
import { ConfirmForm } from '../ConfirmForm.tsx';
import { usePoll } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { go } from '../nav.ts';
import { jobShots, XrayShots } from '../setu.tsx';
import { ErrorLine, IssueLine, Spinner, WorkerBlock } from '../ui.tsx';

// The customer's view of one booking, from the first ping to the receipt.
export function Track({ id }: { id: string }) {
  const { t } = useT();
  const [job, setJob] = useState<JobView | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePoll(async () => {
    try {
      const j = await api<JobView>('GET', `/jobs/${id}`);
      setJob(j);
      setError(null);
      // Someone else's booking: only the confirm page is public.
      if (j.role !== 'customer') go(`/j/${id}`);
      else if (j.status === 'completed' && j.receiptId) go(`/r/${j.receiptId}`);
    } catch (e) {
      setError(errorText(e));
    }
  }, 2000);

  if (!job) return error ? <ErrorLine code={error} /> : <Spinner />;
  if (job.role !== 'customer') return <Spinner />;

  const cancel = async () => {
    await api('POST', `/jobs/${id}/cancel`).catch((e) => setError(errorText(e)));
  };

  return (
    <section className="sheet">
      <IssueLine issue={job.issue} />
      {job.address && <p className="muted small">📍 {job.address}</p>}
      {job.issue.pass?.gated && <p className="small ok-text">🪪 {t('gated_note')}</p>}

      {job.status === 'pinging' && (
        <div className="center">
          <div className="radar" aria-hidden>
            <span />
            <span />
            <span />
            <b />
          </div>
          <h2>{t('pinging')}</h2>
          {job.search && job.search.radiusKm !== null && <p className="muted">{t('pinging_sub', { n: job.search.pinged, km: job.search.radiusKm })}</p>}
          <button className="ghost" onClick={cancel}>
            {t('cancel')}
          </button>
        </div>
      )}

      {job.status === 'no_kaarigar' && (
        <div className="center stack">
          <h2>{t('no_kaarigar')}</h2>
          <p className="muted">{t('try_again_later')}</p>
          <button className="primary block" onClick={() => go('/book')}>
            {t('retry')}
          </button>
        </div>
      )}

      {job.worker && ['assigned', 'arrived', 'awaiting_confirm', 'disputed'].includes(job.status) && (
        <div className="card flat" style={{ marginTop: 12 }}>
          <WorkerBlock
            worker={job.worker}
            extra={
              <p className="small">
                {job.workerNearby ? `✓ ${t('jobs_near_you', { n: job.workerNearby })}` : ''}
                {job.distanceKm !== null && job.distanceKm !== undefined && job.status === 'assigned' ? ` · ${t('km_away', { km: job.distanceKm })}` : ''}
              </p>
            }
          />
        </div>
      )}

      {job.status === 'assigned' && (
        <>
          <p className="center">
            <strong>
              {job.worker?.name} {t('coming')}
            </strong>
          </p>
          <div className="card ink center">
            <div className="muted small">{t('start_code')}</div>
            <div className="start-code">{job.code}</div>
          </div>
          <div className="grid2">
            {job.workerPhone ? (
              <a className="button secondary" href={`tel:+91${job.workerPhone}`}>
                📞 {t('call')}
              </a>
            ) : (
              <span />
            )}
            <button className="ghost" onClick={cancel}>
              {t('cancel')}
            </button>
          </div>
        </>
      )}

      {job.status === 'arrived' && <p className="ok-line center">🔧 {t('in_progress')}</p>}
      {job.xray && ['arrived', 'awaiting_confirm'].includes(job.status) && (
        <XrayShots title={t('xray_see')} task={{ en: job.xray.task, hi: job.xray.taskHi }} steps={jobShots(job)} />
      )}

      {job.status === 'awaiting_confirm' && job.worker && (
        <>
          {job.afterPhoto && <img className="after-photo" src={`/api/jobs/${job.id}/photo/after`} alt="" />}
          <ConfirmForm job={job} needIdentity={false} />
        </>
      )}

      {job.status === 'disputed' && <p className="error">{t('disputed')}</p>}
      {job.status === 'cancelled' && <p className="muted center">✕</p>}
      <ErrorLine code={error} />
    </section>
  );
}
