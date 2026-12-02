import { useState } from 'react';
import { api, errorText, rupees, type JobView } from './api.ts';
import { locate } from './device.ts';
import { useT } from './i18n.ts';
import { go } from './nav.ts';
import { ErrorLine, Stars, upiHref } from './ui.tsx';

// The customer's side of the handshake: what makes a receipt worth something.
export function ConfirmForm({ job, needIdentity }: { job: JobView; needIdentity: boolean }) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [paid, setPaid] = useState<'now' | 'later'>('now');
  const [method, setMethod] = useState<'upi' | 'cash'>('upi');
  const [stars, setStars] = useState(0);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const w = job.worker!;
  const amount = job.amount ?? 0;
  const upi = job.upi ?? (w.upi && amount > 0 ? upiHref(w.upi, w.name, amount, `HunarGo ${job.id}`) : null);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { at, demo } = await locate(5000);
      const r = await api<{ path: string }>('POST', `/jobs/${job.id}/confirm`, {
        ...(needIdentity ? { name, phone } : {}),
        paid,
        method: paid === 'now' ? method : null,
        stars,
        // A stand-in position would fake the on-site check, so it is not sent.
        at: demo ? undefined : at,
      });
      go(r.path);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  if (disputing)
    return (
      <div className="stack">
        <label htmlFor="reason">{t('dispute_ph')}</label>
        <textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        <ErrorLine code={error} />
        <div className="grid2">
          <button className="ghost" onClick={() => setDisputing(false)}>
            {t('back')}
          </button>
          <button
            className="primary"
            disabled={reason.trim().length < 3}
            onClick={() => api('POST', `/jobs/${job.id}/dispute`, { reason }).catch((e) => setError(errorText(e)))}
          >
            {t('send')}
          </button>
        </div>
      </div>
    );

  return (
    <form onSubmit={confirm}>
      <h2>{t('confirm_title')}</h2>
      <div className="receipt-amount">{rupees(amount)}</div>
      {upi && paid === 'now' && method === 'upi' && (
        <a className="button go block" href={upi} style={{ margin: '8px 0' }}>
          {t('pay_upi', { amount: rupees(amount) })}
        </a>
      )}
      {needIdentity && (
        <>
          <label htmlFor="c-name">{t('your_name')}</label>
          <input id="c-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
          <label htmlFor="c-phone">{t('phone')}</label>
          <input id="c-phone" type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
        </>
      )}
      {amount > 0 && (
        <>
          <div className="label" aria-hidden>
            &nbsp;
          </div>
          <div className="seg" role="group">
            <button type="button" aria-pressed={paid === 'now'} onClick={() => setPaid('now')}>
              {t('paid_now')}
            </button>
            <button type="button" aria-pressed={paid === 'later'} onClick={() => setPaid('later')}>
              {t('pay_later')}
            </button>
          </div>
          {paid === 'now' && (
            <div className="seg" role="group" style={{ marginTop: 8 }}>
              <button type="button" aria-pressed={method === 'upi'} onClick={() => setMethod('upi')}>
                {t('method_upi')}
              </button>
              <button type="button" aria-pressed={method === 'cash'} onClick={() => setMethod('cash')}>
                {t('method_cash')}
              </button>
            </div>
          )}
        </>
      )}
      <div className="label">{t('your_rating')}</div>
      <Stars value={stars} onChange={setStars} />
      <ErrorLine code={error} />
      <button className="go block huge" style={{ marginTop: 14 }} disabled={busy || stars === 0}>
        ✓ {t('confirm_btn')}
      </button>
      <p className="hint">{t('confirm_note')}</p>
      <button type="button" className="danger block" onClick={() => setDisputing(true)}>
        {t('dispute')}
      </button>
    </form>
  );
}
