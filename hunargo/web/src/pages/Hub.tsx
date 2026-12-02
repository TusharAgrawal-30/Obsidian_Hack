import '@fontsource-variable/anek-latin/wdth.css';
import '../theme.css';
import './hub.css';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Hammer, Handshake, Gauge, SealCheck, SealWarning, Stamp } from '@phosphor-icons/react';
import { api } from '../api.ts';
import { usePoll, useLoad, useSetup } from '../hooks.ts';
import { LangContext, type Lang } from '../i18n.ts';
import { Link } from '../ui.tsx';
import { bytesOf, canonical, type Json } from '../landing/Verifier.tsx';
import { hubCopy, type HubCopy } from './hub-copy.ts';

// The Hub: one landing page and one live dashboard in front of both apps.
// Every number on it is read from the records or counted from real requests. Nothing is typed in by hand.

type HubData = {
  workers: number;
  workersOnline: number;
  workersTested: number;
  receipts: number;
  onSite: number;
  rupees: number;
  rating: number | null;
  cards: Record<string, number>;
  latestReceiptId: string | null;
};
type Totals = { requests: number; failed: number };
type Hit = { at: number; method: string; route: string; status: number; ms: number; kind: 'api' | 'page' | 'asset' | 'bridge' };
type Snap = { app: string; minutes: (Totals & { t: number })[]; lastMinute: Totals; recent: Hit[]; health: { uptimeS: number } };
type Down = { app: string; down: true; error: string };
type Monitor = { now: number; apps: (Snap | Down)[]; activeDevices: number };
const isUp = (a: Snap | Down): a is Snap => !('down' in a);

const inr = (n: number) => n.toLocaleString('en-IN');
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function span(s: number) {
  if (s < 90) return `${s} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

// A number that counts up when it first arrives and ticks when it changes. Written straight to the DOM
// so the tween does not re-render React on every frame.
function Num({ value, format = inr }: { value: number; format?: (n: number) => string }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const from = shown.current ?? 0;
    const first = shown.current === null;
    if (reduced() || from === value) {
      node.textContent = format(value);
      shown.current = value;
      return;
    }
    if (!first) {
      node.classList.remove('tick');
      void node.offsetWidth;
      node.classList.add('tick');
    }
    const t0 = performance.now();
    const dur = first ? 900 : 480;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const v = Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3)));
      node.textContent = format(v);
      shown.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, format]);
  return <span ref={el} className="hb-num">{format(0)}</span>;
}

function useInView<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (reduced() || !('IntersectionObserver' in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

// ---------- the one memorable thing: a signed receipt that breaks when you edit it ----------

type Receipt = { payload: Record<string, Json> & { amount: number; work: string; issueId: string; issuedAt: string; worker: { name: string } }; signature: string; status: string };
type Verdict = 'checking' | 'ok' | 'bad' | 'unsupported';

// id: undefined while the dashboard numbers load, null when there are no receipts yet.
function Slip({ id, c, lang }: { id: string | null | undefined; c: HubCopy['slip']; lang: Lang }) {
  const receipt = useLoad<Receipt>(id ? `/receipts/${id}` : null).data;
  const keys = useLoad<{ publicKeyPem: string; fingerprint: string }>('/keys').data;
  const setup = useSetup();
  const [amount, setAmount] = useState<number | null>(null);
  const [verdict, setVerdict] = useState<Verdict>('checking');

  const original = receipt?.payload.amount ?? 0;
  const shown = amount ?? original;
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

  if (id === null) return <div className="hb-slip hb-slip-empty">{c.empty}</div>;
  if (id === undefined || !receipt)
    return (
      <div className="hb-slip hb-skeleton" aria-busy="true">
        <span className="hb-sr">...</span>
      </div>
    );

  const p = receipt.payload;
  const work = lang === 'hi' ? (setup?.catalog.issues.find((i) => i.id === p.issueId)?.hi ?? p.work) : p.work;
  const date = new Date(p.issuedAt).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const bad = verdict === 'bad';
  const edited = amount !== null && amount !== original;
  const title = verdict === 'ok' ? c.signed : bad ? c.changed : verdict === 'unsupported' ? c.unsupported : c.checking;
  const sub = verdict === 'ok' ? c.signedP : bad ? c.changedP : verdict === 'unsupported' ? c.unsupportedP : c.checkingP;

  return (
    <article className={`hb-slip ${bad ? 'is-bad' : verdict === 'ok' ? 'is-ok' : ''}`} aria-label={c.label}>
      <header>
        <h2>{c.title}</h2>
        <span className="hb-slip-id">{id}</span>
      </header>
      <dl>
        <div>
          <dt>{c.work}</dt>
          <dd>{work}</dd>
        </div>
        <div>
          <dt>{c.worker}</dt>
          <dd>{p.worker.name}</dd>
        </div>
        <div>
          <dt>{c.issued}</dt>
          <dd>{date}</dd>
        </div>
      </dl>
      <div className="hb-amount">
        <label htmlFor="hb-amt">{c.amount}</label>
        <div className="hb-amount-row">
          <span aria-hidden>₹</span>
          <input
            id="hb-amt"
            inputMode="numeric"
            autoComplete="off"
            value={shown}
            aria-describedby="hb-amt-hint"
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, '').slice(0, 7));
              setAmount(Number.isFinite(n) ? n : 0);
            }}
          />
          {edited && (
            <button type="button" className="hb-link" onClick={() => setAmount(null)}>
              {c.reset}
            </button>
          )}
        </div>
        <p id="hb-amt-hint">{c.hint}</p>
      </div>
      <div className="hb-verdict" role="status" aria-live="polite">
        {bad ? <SealWarning size={28} weight="fill" /> : <SealCheck size={28} weight="fill" />}
        <div>
          <strong>{title}</strong>
          <span>{sub}</span>
        </div>
      </div>
      <footer>
        <span>
          {c.key} {keys?.fingerprint ?? '...'}
        </span>
        <span>
          {c.sig} {receipt.signature.slice(0, 24)}...
        </span>
      </footer>
      {(verdict === 'ok' || bad) && (
        <div key={verdict} className="hb-stamp" aria-hidden>
          {bad ? c.stampBad : c.stampOk}
        </div>
      )}
    </article>
  );
}

// ---------- live dashboard ----------

const CARD_ORDER = ['live', 'test_only', 'fading', 'under_review', 'revoked'] as const;

function RequestsChart({ apps, c }: { apps: Snap[]; c: HubCopy['live'] }) {
  const SLOTS = 20;
  const base = apps[0]?.minutes ?? [];
  const ts = base.slice(-SLOTS).map((m) => m.t);
  const known = ts.map((t) => ({ t, parts: apps.map((a) => a.minutes.find((m) => m.t === t)?.requests ?? 0) }));
  // A fresh server has only a few minutes of history: keep 20 slots so the bars stay thin and the newest sits on the right.
  const rows = [...Array.from({ length: SLOTS - known.length }, (_, i) => ({ t: -i - 1, parts: apps.map(() => 0) })), ...known];
  const max = Math.max(8, ...rows.map((r) => r.parts.reduce((a, b) => a + b, 0)));
  const W = 400;
  const H = 120;
  const slot = W / SLOTS;
  return (
    <figure className="hb-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={c.chart} preserveAspectRatio="none">
        {[0.5, 1].map((f) => (
          <line key={f} x1="0" x2={W} y1={H - H * f * 0.92} y2={H - H * f * 0.92} className="hb-grid" />
        ))}
        {rows.map((r, i) => {
          let y = H;
          const x = i * slot + slot * 0.18;
          if (r.parts.every((v) => v === 0)) return <rect key={r.t} className="hb-bar idle" x={x} width={slot * 0.64} y={H - 2} height={2} rx="1" />;
          return r.parts.map((v, k) => {
            const h = (v / max) * H * 0.92;
            y -= h;
            return <rect key={`${r.t}-${k}`} className={k === 0 ? 'hb-bar series-a' : 'hb-bar series-b'} x={x} width={slot * 0.64} y={y} height={Math.max(h, 0)} rx="2" />;
          });
        })}
      </svg>
      <figcaption>
        <span className="hb-key series-a">{c.go}</span>
        <span className="hb-key series-b">{c.pass}</span>
        <span>{c.chart}</span>
      </figcaption>
    </figure>
  );
}

function Live({ c, hub, mon, failing }: { c: HubCopy['live']; hub: HubData | null; mon: Monitor | null; failing: boolean }) {
  const apps = mon?.apps ?? [];
  const up = apps.filter(isUp);
  const perMinute = up.reduce((t, a) => t + a.lastMinute.requests, 0);
  const cards = hub?.cards ?? {};
  const cardTotal = CARD_ORDER.reduce((t, k) => t + (cards[k] ?? 0), 0);
  const recent = up
    .flatMap((a) => a.recent.filter((h) => h.kind !== 'asset').map((h) => ({ ...h, app: a.app })))
    .sort((a, b) => b.at - a.at)
    .slice(0, 6);

  return (
    <section className="hb-section" id="live" aria-labelledby="live-h">
      <div className="hb-wrap">
        <h2 id="live-h" className="hb-h2">
          {c.h2}
        </h2>
        <p className="hb-p">{c.p}</p>

        <div className="hb-live">
          <div className="hb-figures">
            <div className="hb-fig">
              <strong>
                <Num value={hub?.receipts ?? 0} />
              </strong>
              <span>{c.receipts}</span>
              {hub && hub.receipts > 0 && <small>{c.onSite(hub.onSite, hub.receipts)}</small>}
            </div>
            <div className="hb-fig">
              <strong>
                <Num value={hub?.rupees ?? 0} format={rupees} />
              </strong>
              <span>{c.rupees}</span>
            </div>
            <div className="hb-fig">
              <strong>
                <Num value={cards.live ?? 0} />
              </strong>
              <span>{c.cards}</span>
            </div>
            <div className="hb-fig">
              <strong>
                <Num value={perMinute} />
              </strong>
              <span>{c.requests}</span>
            </div>
          </div>

          <div className="hb-panel">
            <div className="hb-status" aria-label="status">
              {apps.map((a) => (
                <span key={a.app} className={`hb-pill ${isUp(a) ? 'up' : 'down'}`}>
                  <b>{a.app}</b>
                  {isUp(a) ? c.up(span(a.health.uptimeS)) : c.down}
                </span>
              ))}
              {!apps.length && <span className={`hb-pill ${failing ? 'down' : ''}`}>{failing ? c.failing : '...'}</span>}
            </div>

            {up.length > 0 && <RequestsChart apps={up} c={c} />}

            {cardTotal > 0 && (
              <div className="hb-cards">
                <h3>{c.cardHealth}</h3>
                <div className="hb-meter" role="img" aria-label={CARD_ORDER.map((k) => `${c.states[k]} ${cards[k] ?? 0}`).join(', ')}>
                  {CARD_ORDER.map((k) => (cards[k] ? <i key={k} className={`s-${k}`} style={{ flexGrow: cards[k] }} /> : null))}
                </div>
                <ul>
                  {CARD_ORDER.filter((k) => cards[k]).map((k) => (
                    <li key={k}>
                      <i className={`s-${k}`} aria-hidden />
                      {c.states[k]} <b>{cards[k]}</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="hb-log">
              <h3>{c.latest}</h3>
              {recent.length ? (
                <ol>
                  {recent.map((h) => (
                    <li key={`${h.app}-${h.at}-${h.route}-${h.method}`} className={h.status >= 400 ? 'warn' : ''}>
                      <span className="hb-log-status">{h.status}</span>
                      <span className="hb-log-route">
                        {h.method} {h.route}
                      </span>
                      <span className="hb-log-app">{h.app}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="hb-muted">{c.waiting}</p>
              )}
              <p className="hb-note">{c.latestNote}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- doors ----------

function Doors({ c, passUrl }: { c: HubCopy['doors']; passUrl: string }) {
  const href: Record<string, { to: string; external?: boolean }> = {
    worker: { to: '/w' },
    customer: { to: '/book' },
    assessor: { to: passUrl, external: true },
    judge: { to: '/monitor' },
  };
  const icon: Record<string, React.ReactNode> = {
    worker: <Hammer size={26} weight="duotone" />,
    customer: <Handshake size={26} weight="duotone" />,
    assessor: <Stamp size={26} weight="duotone" />,
    judge: <Gauge size={26} weight="duotone" />,
  };
  return (
    <section className="hb-section" id="doors" aria-labelledby="doors-h">
      <div className="hb-wrap">
        <h2 id="doors-h" className="hb-h2">
          {c.h2}
        </h2>
        <ul className="hb-doors">
          {c.rows.map((r) => {
            const h = href[r.id]!;
            const inner = (
              <>
                <span className="hb-door-ic">{icon[r.id]}</span>
                <span className="hb-door-txt">
                  <strong>{r.h}</strong>
                  <span>{r.p}</span>
                </span>
                <ArrowUpRight className="hb-door-go" size={22} weight="bold" aria-hidden />
              </>
            );
            return (
              <li key={r.id}>
                {h.external ? (
                  <a href={h.to} className="hb-door">
                    {inner}
                  </a>
                ) : (
                  <Link to={h.to} className="hb-door">
                    {inner}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

// ---------- the bridge: a real sequence, so it is numbered ----------

function Bridge({ c }: { c: HubCopy['bridge'] }) {
  const [ref, seen] = useInView<HTMLOListElement>();
  return (
    <section className="hb-section" id="bridge" aria-labelledby="bridge-h">
      <div className="hb-wrap">
        <h2 id="bridge-h" className="hb-h2">
          {c.h2}
        </h2>
        <p className="hb-p">{c.p}</p>
        <ol ref={ref} className={`hb-steps ${seen ? 'is-in' : ''}`}>
          {c.steps.map((s, i) => (
            <li key={s.h} style={{ '--i': i } as React.CSSProperties}>
              <span className="hb-step-n">{i + 1}</span>
              <h3>{s.h}</h3>
              <p>{s.p}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------- page ----------

export function Hub() {
  const { lang, setLang } = useContext(LangContext);
  const c = hubCopy(lang);
  const [hub, setHub] = useState<HubData | null>(null);
  const [mon, setMon] = useState<Monitor | null>(null);
  const [failing, setFailing] = useState(false);
  const setup = useSetup();
  const passUrl = setup?.setu.hunarpassUrl ?? 'http://localhost:8787';

  usePoll(async () => {
    try {
      const [h, m] = await Promise.all([api<HubData>('GET', '/hub'), api<Monitor>('GET', '/monitor')]);
      setHub(h);
      setMon(m);
      setFailing(false);
    } catch {
      setFailing(true);
    }
  }, 3000);

  useEffect(() => {
    document.title = c.title;
  }, [c.title]);

  return (
    <div className="hb">
      <a className="hb-skip" href="#hub-main">
        {lang === 'hi' ? 'सीधे सामग्री पर जाएँ' : 'Skip to content'}
      </a>
      <header className="hb-nav">
        <Link to="/" className="hb-brand">
          <img src="/icon.svg" alt="" width={28} height={28} />
          Hunar
        </Link>
        <nav aria-label={c.nav.menu}>
          <a href="#live">{c.nav.live}</a>
          <a href="#doors">{c.nav.doors}</a>
          <a href="#bridge">{c.nav.bridge}</a>
        </nav>
        <div className="hb-lang" role="group" aria-label="Language">
          <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
            EN
          </button>
          <button type="button" lang="hi" aria-pressed={lang === 'hi'} onClick={() => setLang('hi')}>
            हिन्दी
          </button>
        </div>
        <Link to="/start" className="hb-cta">
          {c.nav.open}
        </Link>
      </header>

      <main id="hub-main" className="hb-main">
        <section className="hb-hero">
          <div className="hb-wrap hb-hero-grid">
            <div className="hb-hero-copy">
              <h1>{c.hero.h1}</h1>
              <p className="hb-lede">{c.hero.lede}</p>
              <div className="hb-actions">
                <Link to="/start" className="hb-btn primary">
                  {c.hero.primary}
                </Link>
                <a href="#live" className="hb-btn quiet">
                  {c.hero.secondary}
                </a>
              </div>
            </div>
            <Slip id={hub ? hub.latestReceiptId : undefined} c={c.slip} lang={lang} />
          </div>
        </section>

        <Live c={c.live} hub={hub} mon={mon} failing={failing} />
        <Doors c={c.doors} passUrl={passUrl} />
        <Bridge c={c.bridge} />

        <section className="hb-section hb-limits" aria-labelledby="limits-h">
          <div className="hb-wrap">
            <details>
              <summary id="limits-h">{c.limits.h2}</summary>
              <ul>
                {c.limits.rows.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </details>
          </div>
        </section>
      </main>

      <footer className="hb-foot">
        <div className="hb-wrap">
          <nav aria-label="Links">
            <Link to="/story">{c.foot.story}</Link>
            <Link to="/monitor">{c.foot.monitor}</Link>
            <a href={`${passUrl}/keys`}>{c.foot.keys}</a>
            <a href={passUrl}>{c.foot.pass}</a>
          </nav>
          <p>{c.foot.note}</p>
        </div>
      </footer>
    </div>
  );
}
