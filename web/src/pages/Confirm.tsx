import { useState } from 'react';
import { api, errorText, type JobView } from '../api.ts';
import { ConfirmForm } from '../ConfirmForm.tsx';
import { usePoll } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { go } from '../nav.ts';
import { jobShots, XrayShots } from '../setu.tsx';
import { ErrorLine, IssueLine, Link, Qr, Spinner, WorkerBlock } from '../ui.tsx';

// Opened by scanning the worker's QR. No app, no account: the customer co-signs the job here.
export function Confirm({ id }: { id: string }) {
  const { t } = useT();
  const [job, setJob] = useState<JobView | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePoll(async () => {
    try {
      const j = await api<JobView>('GET', `/jobs/${id}`);
      setJob(j);
      setError(null);
      if (j.role === 'customer' && j.kind !== 'walk_in') go(`/t/${id}`);
    } catch (e) {
      setError(errorText(e));
    }
  }, 2500);

  if (!job) return error ? <ErrorLine code={error} /> : <Spinner />;
  if (job.role === 'customer' && job.kind !== 'walk_in') return <Spinner />;

  return (
    <section className="sheet">
      {job.worker && <h1>{t('confirm_for', { name: job.worker.name })}</h1>}
      <IssueLine issue={job.issue} />
      {job.worker && (
        <div className="card flat">
          <WorkerBlock worker={job.worker} />
        </div>
      )}

      {job.role === 'worker' && job.status === 'awaiting_confirm' && (
        <div className="center">
          <p className="error">{t('worker_self')}</p>
          <Qr path={`/j/${id}`} label={t('show_qr')} />
        </div>
      )}

      {job.xray && job.status === 'awaiting_confirm' && (
        <XrayShots title={t('xray_see')} task={{ en: job.xray.task, hi: job.xray.taskHi }} steps={jobShots(job)} />
      )}

      {job.role !== 'worker' && job.status === 'awaiting_confirm' && job.worker && <ConfirmForm job={job} needIdentity={job.role !== 'customer'} />}

      {job.status === 'completed' && (
        <div className="center stack">
          <p className="ok-line">{t('already_done')}</p>
          {job.receiptId && (
            <Link to={`/r/${job.receiptId}`} className="button go block">
              {t('open_receipt')}
            </Link>
          )}
        </div>
      )}
      {job.status === 'disputed' && <p className="error">{t('disputed')}</p>}
      {job.status === 'cancelled' && <p className="muted center">✕</p>}
      <ErrorLine code={error} />
    </section>
  );
}
