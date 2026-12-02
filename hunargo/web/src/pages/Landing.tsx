import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  Fingerprint,
  Images,
  LinkSimple,
  ListChecks,
  Receipt as ReceiptIcon,
  Scales,
  ShieldCheck,
  Sparkle,
  Ticket,
  Warning,
  Heartbeat,
  IdentificationCard,
} from '@phosphor-icons/react';
import type { Mark, PassView } from '../api.ts';
import { useLoad, useSetup } from '../hooks.ts';
import { LangContext, type Lang } from '../i18n.ts';
import { COPY, type Copy } from '../landing/copy.ts';
import { Verifier } from '../landing/Verifier.tsx';
import { Link, Qr } from '../ui.tsx';
import { PassBadge, XrayShots } from '../setu.tsx';
import { Pulse } from './Pulse.tsx';
import { Receipt } from './Receipt.tsx';
import '../landing/landing.css';

// Seeded demo records. The page shows the real app screens running on them.
const RECEIPT = 'r_seed000000';
const CARD = 'c_demo00ramesh';

type ReceiptApi = {
  payload: { work: string; issueId: string; amount: number; stars: number | null; guaranteeUntil: string | null; issuedAt: string; payment: string; method: string | null; worker: { name: string } };
  keyFingerprint: string;
  xray: { rubricId: string; task: string; taskHi: string; steps: { id: string; en: string; hi: string; mark: Mark; by: 'ai' | 'none'; photo: string }[] } | null;
};
type PulseLite = { pass: PassView | null };

const day = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function Btn({ to, href, kind, children }: { to?: string; href?: string; kind: 'primary' | 'ghost'; children: ReactNode }) {
  const inner = (
    <>
      {children}
      <span className="lp-btn-ic" aria-hidden>
        {href ? <ArrowRight size={18} weight="light" /> : <ArrowUpRight size={18} weight="light" />}
      </span>
    </>
  );
  if (to) return <Link to={to} className={`lp-btn ${kind}`}>{inner}</Link>;
  return (
    <a href={href} className={`lp-btn ${kind}`}>
      {inner}
    </a>
  );
}

function Phone({ children, label, className = '' }: { children: ReactNode; label: string; className?: string }) {
  return (
    <div className={`lp-phone ${className}`} role="group" aria-label={label}>
      <div className="lp-phone-in" tabIndex={0}>
        <div className="lp-embed">{children}</div>
      </div>
    </div>
  );
}

function Bezel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`lp-bezel ${className}`}>
      <div className="lp-core">{children}</div>
    </div>
  );
}

/* ---------- the story: one job, six steps ---------- */

function Rings({ label }: { label: string }) {
  const dots: [number, number, number][] = [
    [175, 128, 1],
    [128, 158, 1],
    [160, 176, 1],
    [210, 96, 2],
    [84, 110, 2],
    [96, 206, 2],
    [258, 190, 3],
    [40, 150, 3],
    [150, 270, 3],
  ];
  return (
    <svg className="lp-rings" viewBox="0 0 300 300" role="img" aria-label={label}>
      {[40, 85, 140].map((r, i) => (
        <circle key={r} cx="150" cy="150" r={r} fill="none" stroke="rgba(236,233,224,0.2)" strokeWidth="1.5" strokeDasharray={i === 0 ? '0' : '4 6'} />
      ))}
      <circle cx="150" cy="150" r="9" fill="#f2a71b" />
      {dots.map(([x, y, wave], i) => (
        <circle key={i} cx={x} cy={y} r={wave === 1 ? 7 : 5} fill={wave === 1 ? '#f2a71b' : 'none'} stroke={wave === 1 ? 'none' : 'rgba(236,233,224,0.55)'} strokeWidth="1.5" opacity={wave === 3 ? 0.55 : 1} />
      ))}
      {[
        ['2 km', 150, 100],
        ['4 km', 150, 55],
        ['8 km', 150, 12],
      ].map(([t, x, y]) => (
        <text key={String(t)} x={x as number} y={y as number} textAnchor="middle" fontSize="11" fill="#8b897f">
          {t}
        </text>
      ))}
    </svg>
  );
}

function Story({ c, lang, receipt, issueCount }: { c: Copy; lang: Lang; receipt: ReceiptApi | null; issueCount: number }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const n = issueCount || 21;

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(Number((e.target as HTMLElement).dataset.i))),
      { rootMargin: '-45% 0px -45% 0px' },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const h = c.how;
  const issueHi = useSetup()?.catalog.issues.find((i) => i.id === receipt?.payload.issueId)?.hi;
  const xray = receipt?.xray;
  const p = receipt?.payload;
  const flowIcons = [<Camera key="c" size={22} weight="light" />, <Sparkle key="s" size={22} weight="light" />, <ListChecks key="l" size={22} weight="light" />];
  const sub = (s: string | ((n: number) => string)) => (typeof s === 'function' ? s(n) : s);

  const visuals: ReactNode[] = [
    <>
      <div className="lp-flow">
        {h.flow.map((f, i) => (
          <div key={f.h} style={{ display: 'contents' }}>
            {i > 0 && (
              <div className="lp-flow-arrow">
                <ArrowRight size={18} weight="light" style={{ transform: 'rotate(90deg)' }} />
              </div>
            )}
            <div className="lp-flow-node">
              <span className="ic">{flowIcons[i]}</span>
              <div>
                <strong>{f.h}</strong>
                <span>{sub(f.s)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="lp-vis-cap">{h.flowCap}</p>
    </>,
    <>
      <Rings label={h.ringsAria} />
      <pre className="lp-code" aria-label={h.weightAria}>
        {'weight = '}<b>e^(-km / 2)</b>{' x verified x rating\n         x 1 / (1 + jobs today)\n         x nearby verified jobs'}
      </pre>
    </>,
    <>
      <div className="lp-digits" aria-label={h.digitsAria}>
        {['4', '7', '2', '9'].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <p className="lp-vis-cap">{h.digitsCap}</p>
    </>,
    xray ? (
      <div className="lp-paper">
        <XrayShots title={h.xrayTitle} task={{ en: xray.task, hi: xray.taskHi }} steps={xray.steps} />
      </div>
    ) : null,
    <>
      <div className="lp-qr-row">
        <Qr path={`/r/${RECEIPT}`} label={h.qrLabel} />
        <ul className="lp-ticks">
          {h.signTicks.map((t) => (
            <li key={t}><Check size={16} weight="bold" />{t}</li>
          ))}
        </ul>
      </div>
    </>,
    p ? (
      <div className="lp-sum">
        <div className="lp-sum-row"><span>{h.sum.work}</span><b>{lang === 'hi' ? (issueHi ?? p.work) : p.work}</b></div>
        <div className="lp-sum-row"><span>{h.sum.worker}</span><b>{p.worker.name}</b></div>
        <div className="lp-sum-row"><span>{h.sum.amount}</span><b>{h.sum.by(`₹${p.amount.toLocaleString('en-IN')}`, p.method === 'upi' ? h.sum.upi : h.sum.cash)}</b></div>
        <div className="lp-sum-row"><span>{h.sum.rating}</span><b className="lp-stars">{'★'.repeat(p.stars ?? 0)}</b></div>
        {p.guaranteeUntil && <div className="lp-sum-row"><span>{h.sum.guarantee}</span><b>{day(p.guaranteeUntil, lang)}</b></div>}
        <span className="lp-chip"><ShieldCheck size={18} weight="light" />{h.sum.signed(receipt?.keyFingerprint ?? '')}</span>
      </div>
    ) : null,
  ];

  return (
    <div className="lp-story">
      <div>
        {h.steps.map((s, i) => (
          <article key={i} className={`lp-step ${active === i ? 'on' : ''}`} data-i={i} ref={(el) => { refs.current[i] = el; }}>
            <span className="lp-step-n">{h.stepOf(i + 1)}</span>
            <h3>{s.h}</h3>
            <p>{s.t(n)}</p>
            <div className="lp-step-inline lp-bezel">
              <div className="lp-core">
                <div className="lp-vis">{visuals[i]}</div>
              </div>
            </div>
          </article>
        ))}
      </div>
      <div className="lp-stage lp-bezel" aria-hidden="true">
        <div className="lp-core">
          {visuals.map((v, i) => (
            <div key={i} className={`lp-vis ${active === i ? 'on' : ''}`}>
              {v}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- guards ---------- */

const GUARD_TABS = [
  { id: 'receipts', icon: <ReceiptIcon size={20} weight="light" /> },
  { id: 'photos', icon: <Images size={20} weight="light" /> },
  { id: 'dispatch', icon: <Scales size={20} weight="light" /> },
  { id: 'cards', icon: <IdentificationCard size={20} weight="light" /> },
] as const;

function Guards({ c }: { c: Copy }) {
  const [tab, setTab] = useState<(typeof GUARD_TABS)[number]['id']>('receipts');
  const items = c.guards.items[tab];
  return (
    <>
      <div className="lp-tabs" role="tablist" aria-label={c.guards.aria}>
        {GUARD_TABS.map((g) => (
          <button key={g.id} type="button" role="tab" id={`tab-${g.id}`} aria-selected={tab === g.id} aria-controls="lp-guard-panel" className="lp-tab" onClick={() => setTab(g.id)}>
            {g.icon}
            {c.guards.tabs[g.id]}
          </button>
        ))}
      </div>
      <div className="lp-bezel lp-guard-panel" id="lp-guard-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <div className="lp-core">
          <ul className="lp-guards" key={tab}>
            {items.map(([h, t]) => (
              <li key={h}>
                <h3>{h}</h3>
                <p>{t}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

/* ---------- page ---------- */

export function Landing() {
  const setup = useSetup();
  const passUrl = setup?.setu.hunarpassUrl ?? null;
  // The page language is its own choice, so the app's default (Hindi) is not forced on judges.
  const [lang, setLang] = useState<Lang>('en');
  const c = COPY[lang];
  const receipt = useLoad<ReceiptApi>(`/receipts/${RECEIPT}`).data;
  const ramesh = useLoad<PulseLite>('/pulse/c_demo00ramesh').data?.pass ?? null;
  const suresh = useLoad<PulseLite>('/pulse/c_demo02suresh').data?.pass ?? null;
  const anita = useLoad<PulseLite>('/pulse/c_demo03anita').data?.pass ?? null;
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.body.classList.add('lp-body');
    const before = document.title;
    return () => {
      document.body.classList.remove('lp-body');
      document.title = before;
    };
  }, []);

  useEffect(() => {
    document.title = c.title;
  }, [c.title]);

  // Reveal-on-scroll is armed only once this runs, so content is never hidden without JS.
  useEffect(() => {
    const el = root.current;
    if (!el || !('IntersectionObserver' in window)) return;
    el.classList.add('armed');
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    el.querySelectorAll('[data-rv]').forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  const rv = (d = 0) => ({ 'data-rv': '', style: { '--d': d } as React.CSSProperties });
  const people = c.final.people;

  return (
    <LangContext.Provider value={{ lang, setLang }}>
      <div className="lp" ref={root} lang={lang}>
        <nav className="lp-nav" aria-label="Main">
          <Link to="/" className="lp-brand">
            <img src="/icon.svg" alt="" width={28} height={28} />
            HunarGo
          </Link>
          <div className="lp-nav-links">
            <a href="#how">{c.nav.how}</a>
            <a href="#bridge">{c.nav.bridge}</a>
            <a href="#proof">{c.nav.proof}</a>
            <a href="#plan">{c.nav.plan}</a>
          </div>
          <div className="lp-lang" role="group" aria-label={c.langLabel}>
            <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
            <button type="button" lang="hi" aria-pressed={lang === 'hi'} onClick={() => setLang('hi')}>हिन्दी</button>
          </div>
          <Btn to="/start" kind="primary">{c.nav.open}</Btn>
        </nav>

        <main>
        <header className="lp-hero">
          <div className="lp-wrap lp-hero-grid">
            <div className="lp-hero-copy">
              <h1 className="lp-h1">{c.hero.h1}</h1>
              <p className="lp-lede">{c.hero.lede}</p>
              <div className="lp-cta-row">
                <Btn to="/start" kind="primary">{c.nav.open}</Btn>
                <Btn href="#how" kind="ghost">{c.hero.seeHow}</Btn>
              </div>
            </div>
            <div className="lp-hero-stage">
              <Phone label={c.hero.phoneReceipt} className="front">
                <Receipt id={RECEIPT} />
              </Phone>
              <Phone label={c.hero.phoneCard} className="small back">
                <Pulse id={CARD} />
              </Phone>
            </div>
          </div>
        </header>

        <section className="lp-wrap lp-facts" aria-label={c.facts.label}>
          <div className="lp-fact-big" {...rv()}>
            <p className="lp-num">344</p>
            <p>{c.facts.receipts}</p>
          </div>
          <div className="lp-fact-stack">
            <div className="lp-fact-small" {...rv(1)}>
              <p className="lp-num">58</p>
              <p>{c.facts.tests}</p>
            </div>
            <div className="lp-fact-small" {...rv(2)}>
              <p className="lp-num">₹0</p>
              <p>{c.facts.commission}</p>
            </div>
          </div>
        </section>

        <section className="lp-section" id="why">
          <div className="lp-wrap">
            <h2 className="lp-h2 wide" {...rv()}>{c.why.h2}</h2>
            <div className="lp-rows">
              {c.why.rows.map((r) => (
                <div key={r.h} className="lp-row" {...rv()}>
                  <h3>{r.h}</h3>
                  <div>
                    <p>{r.p}</p>
                    <p className="answer"><ArrowRight size={16} weight="bold" />{r.a}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section" id="how" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <h2 className="lp-h2" {...rv()}>{c.how.h2}</h2>
            <p className="lp-lede" {...rv(1)}>{c.how.lede}</p>
            <Story c={c} lang={lang} receipt={receipt} issueCount={setup?.catalog.issues.length ?? 0} />
          </div>
        </section>

        <section className="lp-section" id="bridge">
          <div className="lp-wrap">
            <h2 className="lp-h2" {...rv()}>{c.bridge.h2}</h2>
            <p className="lp-lede" {...rv(1)}>{c.bridge.lede}</p>

            <div className="lp-loop" {...rv()}>
              <Bezel className="lp-node">
                <h3>{passUrl ? <a href={passUrl}>HunarPass</a> : 'HunarPass'}</h3>
                <p>{c.bridge.pass.p}</p>
                <span className="when">{c.bridge.pass.when}</span>
              </Bezel>
              <div className="lp-lanes" aria-label={c.bridge.lanesAria}>
                {c.bridge.lanes.map((label, i) => (
                  <div key={label} className={`lp-lane ${i > 0 ? 'back' : ''}`}>
                    <span className="lp-lane-label">{label}</span>
                    <div className="lp-lane-line"><b><i /></b></div>
                  </div>
                ))}
              </div>
              <Bezel className="lp-node">
                <h3>HunarGo</h3>
                <p>{c.bridge.go.p}</p>
                <span className="when">{c.bridge.go.when}</span>
              </Bezel>
            </div>

            <div className="lp-bento">
              <Bezel className="lp-cell c-a">
                <span className="ic"><LinkSimple size={24} weight="light" /></span>
                <h3>{c.bridge.a.h}</h3>
                <p>{c.bridge.a.p}</p>
                <ul className="lp-ticks">
                  {c.bridge.a.ticks.map((t) => (
                    <li key={t}><Check size={16} weight="bold" />{t}</li>
                  ))}
                </ul>
              </Bezel>
              <Bezel className="lp-cell c-b">
                <span className="ic"><Camera size={24} weight="light" /></span>
                <h3>{c.bridge.b.h}</h3>
                <p>{c.bridge.b.p}</p>
                {receipt?.xray && (
                  <div className="lp-paper">
                    <XrayShots title={c.bridge.b.title} task={{ en: receipt.xray.task, hi: receipt.xray.taskHi }} steps={receipt.xray.steps} />
                  </div>
                )}
              </Bezel>
              <Bezel className="lp-cell c-c">
                <span className="ic"><Heartbeat size={24} weight="light" /></span>
                <h3>{c.bridge.c.h}</h3>
                <p>{c.bridge.c.p}</p>
                <div className="lp-paper lp-pass-list">
                  {ramesh && <PassBadge pass={ramesh} />}
                  {anita && <PassBadge pass={anita} />}
                  {suresh && <PassBadge pass={suresh} />}
                </div>
              </Bezel>
              <Bezel className="lp-cell c-d">
                <span className="ic"><Warning size={24} weight="light" /></span>
                <h3>{c.bridge.d.h}</h3>
                <p>{c.bridge.d.p}</p>
                <div className="lp-chips">
                  {c.bridge.d.chips.map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
              </Bezel>
              <Bezel className="lp-cell c-e">
                <div>
                  <span className="ic" style={{ background: 'rgba(26,17,0,.14)', color: 'var(--acc-ink)', marginBottom: 18 }}><Ticket size={24} weight="light" /></span>
                  <h3>{c.bridge.e.h}</h3>
                  <p style={{ marginTop: 12 }}>{c.bridge.e.p}</p>
                </div>
                <div>
                  <div className="lp-meter" aria-hidden><span className="on" /><span className="on" /><span className="on" /></div>
                  <p className="lp-meter-cap">{c.bridge.e.cap}</p>
                  <p className="lp-meter-note">{c.bridge.e.note}</p>
                </div>
              </Bezel>
            </div>
          </div>
        </section>

        <section className="lp-section" id="proof" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <h2 className="lp-h2 wide" {...rv()}>{c.proof.h2}</h2>
            <p className="lp-lede" {...rv(1)}>{c.proof.lede}</p>
            <Verifier receiptId={RECEIPT} c={c.verify} lang={lang} />
            <Guards c={c} />
          </div>
        </section>

        <section className="lp-section" id="plan" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <h2 className="lp-h2 wide" {...rv()}>{c.plan.h2}</h2>
            <div className="lp-bezel lp-price" {...rv(1)}>
              {c.plan.cols.map((col, i) => (
                <div key={col.who}>
                  <p className="who">{col.who}</p>
                  <p className={`lp-num ${col.text ? 'text' : ''} ${i === 3 ? 'free' : ''}`}>{col.n}</p>
                  <p>{col.p}</p>
                </div>
              ))}
            </div>
            <p className="lp-price-note">{c.plan.note}</p>
          </div>
        </section>

        <section className="lp-section" id="limits" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <h2 className="lp-h2" {...rv()}>{c.limits.h2}</h2>
            <div className="lp-limits">
              {c.limits.items.map(([h, p], i) => (
                <div key={h} {...rv(i % 2)}>
                  <h3>{h}</h3>
                  <p>{p}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section lp-final" id="try" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <p className="lp-hindi" lang="hi" {...rv()}>{c.final.hindi}</p>
            <h2 className="lp-h2 wide" {...rv(1)}>{c.final.h2}</h2>
            <div className="lp-cta-row" {...rv(2)}>
              <Btn to="/start" kind="primary">{c.final.open}</Btn>
              <Btn to="/ops" kind="ghost">{c.final.map}</Btn>
              {passUrl && (
                <Btn href={`${passUrl}/c/${CARD}`} kind="ghost">
                  {c.final.pass}
                </Btn>
              )}
            </div>
            <div className="lp-logins" {...rv()}>
              {people.map(([n, ph, st]) => (
                <div key={ph} className="lp-login">
                  <div>
                    <strong>{n}</strong>
                    <span>{c.final.login(ph!)}</span>
                  </div>
                  <span className="state">{st}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        </main>

        <footer className="lp-foot">
          <div className="lp-wrap lp-foot-in">
            <span><Fingerprint size={16} weight="light" style={{ verticalAlign: '-3px', marginRight: 8 }} />{c.foot.left}</span>
            <span>{c.foot.right}</span>
          </div>
        </footer>
      </div>
    </LangContext.Provider>
  );
}
