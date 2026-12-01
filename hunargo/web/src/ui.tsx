import { useEffect, useRef, useState, type ReactNode } from 'react';
import { rupees, type Issue, type WorkerCard } from './api.ts';
import { useT } from './i18n.ts';
import { go } from './nav.ts';
import { PassBadge } from './setu.tsx';

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}

export function Stars({ value, onChange, size = 'big' }: { value: number; onChange?: (n: number) => void; size?: 'big' | 'small' }) {
  return (
    <div className={`stars ${size}`} role={onChange ? 'radiogroup' : undefined} aria-label={`${value} / 5`}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n}`} className={n <= value ? 'on' : ''} onClick={() => onChange(n)}>
            ★
          </button>
        ) : (
          <span key={n} className={n <= Math.round(value) ? 'on' : ''} aria-hidden>
            ★
          </span>
        ),
      )}
    </div>
  );
}

export function Qr({ path, label }: { path: string; label?: string }) {
  return (
    <figure className="qr">
      <img src={`/api/qr.svg?path=${encodeURIComponent(path)}`} alt={label ?? path} width={240} height={240} />
      {label && <figcaption>{label}</figcaption>}
    </figure>
  );
}

export function CopyLink({ path }: { path: string }) {
  const { t } = useT();
  const [done, setDone] = useState(false);
  const url = `${location.origin}${path}`;
  return (
    <div className="copy-link">
      <code>{url}</code>
      <button
        type="button"
        className="secondary small"
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ url });
            else await navigator.clipboard.writeText(url);
            setDone(true);
          } catch {
            /* share sheet closed */
          }
        }}
      >
        {done ? t('copied') : t('copy')}
      </button>
    </div>
  );
}

export function Countdown({ ms, total = 30_000 }: { ms: number; total?: number }) {
  const [left, setLeft] = useState(ms);
  const start = useRef({ at: Date.now(), ms });
  useEffect(() => {
    start.current = { at: Date.now(), ms };
    setLeft(ms);
  }, [ms]);
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, start.current.ms - (Date.now() - start.current.at))), 250);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="countdown" aria-label={`${Math.ceil(left / 1000)}s`}>
      <div style={{ width: `${Math.min(100, (left / total) * 100)}%` }} />
      <span>{Math.ceil(left / 1000)}s</span>
    </div>
  );
}

export function IssueLine({ issue }: { issue: Issue }) {
  const { pick, t } = useT();
  return (
    <div className="issue-line">
      <strong>{pick(issue)}</strong>
      <span className="muted">{t('price_band', { min: rupees(issue.min), max: rupees(issue.max) })}</span>
    </div>
  );
}

const TRADE_ICON: Record<string, string> = { electrician: '⚡', plumber: '🚰', carpenter: '🪚', appliance: '❄️', painter: '🖌️' };
export const tradeIcon = (t: string) => TRADE_ICON[t] ?? '🔧';

export function WorkerBlock({ worker, extra }: { worker: WorkerCard; extra?: ReactNode }) {
  const { t } = useT();
  return (
    <div className="worker-block">
      <div className="avatar" aria-hidden>
        {worker.name.slice(0, 1)}
      </div>
      <div>
        <div className="worker-name">
          {worker.name}
          {worker.verified && <span className="badge ok">✓ {t('skill_passed')}</span>}
        </div>
        <div className="muted">
          {worker.rating !== null ? `★ ${worker.rating.toFixed(1)} (${worker.ratings}) · ` : ''}
          {worker.trades.map(tradeIcon).join(' ')}
        </div>
        {worker.passes?.map((p) => <PassBadge key={p.credentialId} pass={p} />)}
        {extra}
        <Link to={`/k/${worker.id}`} className="small-link">
          {t('khata')} →
        </Link>
      </div>
    </div>
  );
}

export function upiHref(vpa: string, name: string, amount: number, note: string): string {
  const q = new URLSearchParams({ pa: vpa, pn: name, am: String(amount), cu: 'INR', tn: note });
  return `upi://pay?${q.toString()}`;
}

export function Spinner() {
  const { t } = useT();
  return (
    <p className="loading" role="status">
      {t('loading')}
    </p>
  );
}

export function ErrorLine({ code }: { code: string | null }) {
  const { err } = useT();
  if (!code) return null;
  return (
    <p className="error" role="alert">
      {err(code)}
    </p>
  );
}
