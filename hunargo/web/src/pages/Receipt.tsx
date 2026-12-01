import { useState } from 'react';
import { api, errorText, rupees, type ReceiptPayload } from '../api.ts';
import { useLoad, useSetup } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { go } from '../nav.ts';
import { XrayShots } from '../setu.tsx';
import { ErrorLine, Link, Qr, Spinner, Stars } from '../ui.tsx';
import type { Mark } from '../api.ts';

type ReceiptData = {
  payload: ReceiptPayload;
  status: 'valid' | 'invalid_signature';
  receivedAt: number | null;
  workerSays: string | null;
  guaranteeOpen: boolean;
  callbackJobId: string | null;
  afterPhoto: string | null;
  viewer: 'worker' | 'customer' | 'other';
  keyFingerprint: string;
  xray: { rubricId: string; task: string; taskHi: string; steps: { id: string; en: string; hi: string; mark: Mark; by: 'ai' | 'none'; photo: string }[] } | null;
};

export function Receipt({ id }: { id: string }) {
  const { t, pick, lang } = useT();
  const setup = useSetup();
  const { data, error } = useLoad<ReceiptData>(`/receipts/${id}`);
  const [actionError, setActionError] = useState<string | null>(null);
  if (error) return <ErrorLine code={error} />;
  if (!data) return <Spinner />;
  const p = data.payload;
  const issue = setup?.catalog.issues.find((i) => i.id === p.issueId);
  const date = (iso: string) => new Date(iso).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const valid = data.status === 'valid';

  return (
    <section className="sheet">
      <div className={`verdict ${valid ? 'good' : 'bad'}`} role="status">
        {valid ? `✓ ${t('valid')}` : `✕ ${t('invalid')}`}
      </div>
      <div className="row spread">
        <h1>{t('receipt')}</h1>
        <span className="muted small">{p.id}</span>
      </div>
      <div className="receipt-amount">{rupees(p.amount)}</div>
      <p>
        <strong>{issue ? pick(issue) : p.work}</strong>
      </p>
      <dl className="facts">
        <dt>{t('kaarigar')}</dt>
        <dd>
          <Link to={`/k/${p.worker.id}`}>{p.worker.name}</Link>
        </dd>
        <dt>{t('customer')}</dt>
        <dd>{p.customer}</dd>
        <dt>✓</dt>
        <dd>{p.witness === 'on_site' ? t('witness_on_site') : t('witness_confirmed')}</dd>
        <dt>₹</dt>
        <dd>
          {p.payment === 'now' ? t('paid_by', { m: p.method === 'upi' ? 'UPI' : t('method_cash') }) : data.receivedAt ? t('received') : t('unpaid')}
        </dd>
        {p.stars !== null && (
          <>
            <dt>{t('rating')}</dt>
            <dd>
              <Stars value={p.stars} size="small" />
            </dd>
          </>
        )}
        {p.guaranteeUntil && (
          <>
            <dt>🛡</dt>
            <dd>{t('guarantee_until', { d: new Date(p.guaranteeUntil).toLocaleDateString() })}</dd>
          </>
        )}
        <dt>🕒</dt>
        <dd>{date(p.issuedAt)}</dd>
      </dl>
      {data.afterPhoto && <img className="after-photo" src={data.afterPhoto} alt="" />}
      {data.xray && <XrayShots title={t('xray_receipt')} task={{ en: data.xray.task, hi: data.xray.taskHi }} steps={data.xray.steps} />}

      {data.viewer === 'customer' && data.guaranteeOpen && (
        <button
          className="warn block"
          style={{ marginTop: 14 }}
          onClick={async () => {
            try {
              const r = await api<{ id: string }>('POST', `/receipts/${id}/callback`);
              go(`/t/${r.id}`);
            } catch (e) {
              setActionError(errorText(e));
            }
          }}
        >
          {t('came_back')}
        </button>
      )}
      {data.callbackJobId && data.viewer === 'customer' && (
        <p className="ok-line" style={{ marginTop: 14 }}>
          <Link to={`/t/${data.callbackJobId}`}>{t('callback_open')} →</Link>
        </p>
      )}
      <ErrorLine code={actionError} />

      <Qr path={`/r/${id}`} label={t('scan_verify')} />
      <p className="hint center">
        {t('key')}: <code>{data.keyFingerprint}</code>
      </p>
      <div className="no-print center">
        <button className="ghost small" onClick={() => print()}>
          {t('print')}
        </button>
      </div>
    </section>
  );
}
