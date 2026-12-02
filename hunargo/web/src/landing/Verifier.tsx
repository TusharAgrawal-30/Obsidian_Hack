import { useEffect, useMemo, useState } from 'react';
import { SealCheck, SealWarning } from '@phosphor-icons/react';
import { useLoad, useSetup } from '../hooks.ts';
import type { Lang } from '../i18n.ts';
import type { Copy } from './copy.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

// The same canonical form the server signs: sorted keys, no whitespace.
export function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k]!)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export const bytesOf = (b64: string): Uint8Array<ArrayBuffer> => {
  const clean = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

type Receipt = { payload: Record<string, Json> & { amount: number; work: string; issueId: string; stars: number | null; issuedAt: string; worker: { name: string } }; signature: string; status: string };
type Keys = { publicKeyPem: string; fingerprint: string };
type Verdict = 'checking' | 'ok' | 'bad' | 'unsupported';

const day = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

// Checks a real receipt's signature with the browser's own crypto. Change the amount and the check fails.
export function Verifier({ receiptId, c, lang }: { receiptId: string; c: Copy['verify']; lang: Lang }) {
  const { data: receipt } = useLoad<Receipt>(`/receipts/${receiptId}`);
  const { data: keys } = useLoad<Keys>('/keys');
  const setup = useSetup();
  const [amount, setAmount] = useState<number | null>(null);
  const [verdict, setVerdict] = useState<Verdict>('checking');

  const original = receipt?.payload.amount ?? null;
  const shown = amount ?? original ?? 0;
  const body = useMemo(() => (receipt ? ({ ...receipt.payload, amount: shown } as Json) : null), [receipt, shown]);

  useEffect(() => {
    if (!receipt || !keys || !body) return;
    let live = true;
    (async () => {
      try {
        const der = bytesOf(keys.publicKeyPem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''));
        const key = await crypto.subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']);
        const ok = await crypto.subtle.verify('Ed25519', key, bytesOf(receipt.signature), new TextEncoder().encode(canonical(body)));
        if (live) setVerdict(ok ? 'ok' : 'bad');
      } catch {
        if (live) setVerdict('unsupported');
      }
    })();
    return () => {
      live = false;
    };
  }, [receipt, keys, body]);

  if (!receipt || !receipt.signature) return <div className="lp-bezel" aria-busy="true"><div className="lp-core" style={{ minHeight: 320 }} /></div>;
  const p = receipt.payload;
  const edited = amount !== null && amount !== original;

  return (
    <div className="lp-verify">
      <div className="lp-bezel">
        <div className="lp-core">
          <dl className="lp-fields">
            <div className="lp-field">
              <dt>{c.work}</dt>
              <dd>{lang === 'hi' ? (setup?.catalog.issues.find((i) => i.id === p.issueId)?.hi ?? p.work) : p.work}</dd>
            </div>
            <div className="lp-field">
              <dt>{c.worker}</dt>
              <dd>{p.worker.name}</dd>
            </div>
            <div className="lp-field">
              <dt>{c.issued}</dt>
              <dd>{day(p.issuedAt, lang)}</dd>
            </div>
            <div className="lp-field">
              <dt>
                <label htmlFor="lp-amount">{c.amount}</label>
              </dt>
              <dd>
                <div className="lp-amount">
                  <span aria-hidden>₹</span>
                  <input
                    id="lp-amount"
                    inputMode="numeric"
                    value={shown}
                    aria-describedby="lp-amount-hint"
                    onChange={(e) => {
                      const n = Number(e.target.value.replace(/\D/g, '').slice(0, 7));
                      setAmount(Number.isFinite(n) ? n : 0);
                    }}
                  />
                  {edited && (
                    <button type="button" onClick={() => setAmount(null)}>
                      {c.reset}
                    </button>
                  )}
                </div>
                <p className="lp-hint" id="lp-amount-hint">
                  {c.hint}
                </p>
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="lp-bezel">
        <div className={`lp-core lp-verdict ${verdict === 'ok' ? 'ok' : verdict === 'bad' ? 'bad' : ''}`} role="status" aria-live="polite">
          <div className="lp-verdict-ic">{verdict === 'bad' ? <SealWarning size={40} weight="light" /> : <SealCheck size={40} weight="light" />}</div>
          {verdict === 'ok' && (
            <>
              <h3>{edited ? c.okEdited : c.ok}</h3>
              <p>{c.okP}</p>
            </>
          )}
          {verdict === 'bad' && (
            <>
              <h3>{c.bad}</h3>
              <p>{c.badP}</p>
            </>
          )}
          {verdict === 'checking' && (
            <>
              <h3>{c.checking}</h3>
              <p>{c.checkingP}</p>
            </>
          )}
          {verdict === 'unsupported' && (
            <>
              <h3>{c.unsupported}</h3>
              <p>{c.unsupportedP(receipt.status)}</p>
            </>
          )}
          <p className="lp-mono">
            {c.key} {keys?.fingerprint ?? '...'}
            <br />
            {c.sig} {receipt.signature.slice(0, 44)}...
          </p>
        </div>
      </div>
    </div>
  );
}
