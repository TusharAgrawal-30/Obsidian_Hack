import { useRef, useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { usePoll } from '../hooks.ts';
import './monitor.css';

// The live monitor: what HunarGo and HunarPass are handling right now, read from GET /api/monitor every
// 2 seconds. Every number is counted by the servers from real requests (server/monitor.ts).

type Totals = { requests: number; failed: number; serverErrors: number; errorRate: number; avgMs: number; p95Ms: number };
type Hit = { at: number; method: string; route: string; status: number; ms: number; kind: 'api' | 'page' | 'asset' | 'bridge' };
type Snap = {
  app: string;
  now: number;
  startedAt: number;
  lastMinute: Totals;
  last5Minutes: Totals & { p50Ms: number; p99Ms: number; maxMs: number };
  sinceStart: { requests: number; failed: number };
  minutes: (Totals & { t: number })[];
  activeDevices: { lastMinute: number; last5Minutes: number };
  byKind: Record<Hit['kind'], number>;
  byStatus: Record<'2xx' | '3xx' | '4xx' | '5xx', number>;
  routes: { method: string; route: string; requests: number; failed: number; avgMs: number; p95Ms: number }[];
  recent: Hit[];
  health: { uptimeS: number; rssMb: number; heapMb: number; eventLoopP99Ms: number; node: string };
};
type Down = { app: string; down: true; error: string };
type MonitorData = { now: number; apps: (Snap | Down)[]; activeDevices: number };

// Categorical slots 1 and 2 of the reference palette, checked for colour-blind separation on this surface.
const COLOR: Record<string, string> = { HunarGo: '#2a78d6', HunarPass: '#eb6834' };
const up = (a: Snap | Down): a is Snap => !('down' in a);

const n = (v: number) => v.toLocaleString('en-IN');
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`);
const clock = (t: number, seconds = false) =>
  new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(seconds && { second: '2-digit' }) });
function since(s: number) {
  if (s < 90) return `${s} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}
const statusClass = (s: number) => (s >= 500 ? 'bad' : s >= 400 ? 'warn' : 'ok');

export function Monitor() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [failing, setFailing] = useState(false);
  // Log rows that arrived since the previous refresh are marked, so each action shows up as it happens.
  const seen = useRef<Set<string>>(new Set());
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  usePoll(async () => {
    try {
      const next = await api<MonitorData>('GET', '/monitor');
      const keys = next.apps.filter(up).flatMap((a) => a.recent.map((h) => rowKey(a.app, h)));
      const first = seen.current.size === 0;
      setFresh(new Set(first ? [] : keys.filter((k) => !seen.current.has(k))));
      seen.current = new Set(keys);
      setData(next);
      setFailing(false);
    } catch {
      setFailing(true);
    }
  }, 2000);

  if (!data) return <p className="muted">{failing ? 'The monitor cannot reach HunarGo.' : 'Loading live numbers…'}</p>;

  const apps = data.apps.filter(up);
  const sum = (f: (a: Snap) => number) => apps.reduce((t, a) => t + f(a), 0);
  const reqMin = sum((a) => a.lastMinute.requests);
  const failMin = sum((a) => a.lastMinute.failed);
  const req5 = sum((a) => a.last5Minutes.requests);
  const avg5 = req5 ? sum((a) => a.last5Minutes.avgMs * a.last5Minutes.requests) / req5 : 0;

  const log = apps
    .flatMap((a) => a.recent.map((h) => ({ ...h, app: a.app })))
    .sort((x, y) => y.at - x.at)
    .slice(0, 40);
  const routes = apps
    .flatMap((a) => a.routes.map((r) => ({ ...r, app: a.app })))
    .sort((x, y) => y.requests - x.requests)
    .slice(0, 14);

  // Minute buckets from both apps, lined up by clock minute.
  const times = [...new Set(apps.flatMap((a) => a.minutes.map((m) => m.t)))].sort((a, b) => a - b).slice(-30);
  const per = (a: Snap, pick: (m: Totals) => number) => {
    const byT = new Map(a.minutes.map((m) => [m.t, m]));
    return times.map((t) => {
      const m = byT.get(t);
      return m ? pick(m) : 0;
    });
  };
  const series = (pick: (m: Totals) => number) => apps.map((a) => ({ name: a.app, color: COLOR[a.app] ?? '#52514e', values: per(a, pick) }));

  return (
    <div className="mon">
      <header className="mon-head">
        <div>
          <h1>Live monitor</h1>
          <p className="muted">
            Counted by the servers from real requests to HunarGo and HunarPass. Refreshed every 2 seconds; this page's own refreshes are not counted.
          </p>
        </div>
        <ul className="mon-apps" aria-label="App status">
          {data.apps.map((a) => (
            <li key={a.app} className={up(a) ? 'is-up' : 'is-down'}>
              <span className="swatch" style={{ background: COLOR[a.app] }} aria-hidden="true" />
              <b>{a.app}</b> {up(a) ? <>up {since(a.health.uptimeS)}</> : <>down: {a.down && a.error}</>}
            </li>
          ))}
          <li className={failing ? 'is-down' : 'is-up'}>
            {failing ? 'Refresh failed, showing the last numbers' : <>Updated {clock(data.now, true)}</>}
          </li>
        </ul>
      </header>

      <section className="mon-tiles" aria-label="Headline numbers">
        <Tile label="Requests per minute" value={n(reqMin)} note="last 60 seconds">
          <Split apps={apps} of={(a) => n(a.lastMinute.requests)} />
        </Tile>
        <Tile label="Failed requests" value={n(failMin)} note={`${reqMin ? ((failMin / reqMin) * 100).toFixed(1) : '0'}% error rate, last 60 seconds`} alert={failMin > 0}>
          <Split apps={apps} of={(a) => `${n(a.lastMinute.failed)} (${a.lastMinute.serverErrors} server)`} />
        </Tile>
        <Tile label="Average response time" value={req5 ? ms(avg5) : '–'} note="last 5 minutes">
          <Split apps={apps} of={(a) => (a.last5Minutes.requests ? `avg ${ms(a.last5Minutes.avgMs)}, P95 ${ms(a.last5Minutes.p95Ms)}` : 'no requests yet')} />
        </Tile>
        <Tile label="Active devices" value={n(data.activeDevices)} note="phones and browsers seen in the last 5 minutes">
          <Split apps={apps} of={(a) => `${a.activeDevices.last5Minutes} (${a.activeDevices.lastMinute} this minute)`} />
        </Tile>
      </section>

      <Legend apps={apps} />
      <section className="mon-charts">
        <MinuteChart title="Requests per minute" times={times} series={series((m) => m.requests)} kind="stack" format={n} />
        <MinuteChart title="Failed requests per minute" times={times} series={series((m) => m.failed)} kind="stack" format={n} />
        <MinuteChart title="Response time per minute, P95" times={times} series={series((m) => m.p95Ms)} kind="line" format={ms} />
        <MinuteChart title="Average response time per minute" times={times} series={series((m) => m.avgMs)} kind="line" format={ms} />
      </section>
      <details className="mon-table-view">
        <summary>The charts as a table</summary>
        <div className="mon-scroll">
          <table>
            <thead>
              <tr>
                <th>Minute</th>
                {apps.map((a) => (
                  <th key={a.app} colSpan={4}>
                    {a.app}: requests, failed, avg, P95
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...times].reverse().map((t) => (
                <tr key={t}>
                  <td>{clock(t)}</td>
                  {apps.map((a) => {
                    const m = a.minutes.find((x) => x.t === t);
                    return [n(m?.requests ?? 0), n(m?.failed ?? 0), ms(m?.avgMs ?? 0), ms(m?.p95Ms ?? 0)].map((v, i) => (
                      <td key={`${a.app}${i}`} className="num">
                        {v}
                      </td>
                    ));
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <div className="mon-two">
        <section className="mon-card">
          <h2>Live requests</h2>
          <p className="muted small">Newest first. Ids, phone numbers and tokens are replaced with :id.</p>
          <div className="mon-scroll">
            <table className="mon-log">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>App</th>
                  <th>Request</th>
                  <th>Status</th>
                  <th className="num">Took</th>
                </tr>
              </thead>
              <tbody>
                {log.map((h) => (
                  <tr key={rowKey(h.app, h)} className={fresh.has(rowKey(h.app, h)) ? 'fresh' : undefined}>
                    <td className="num">{clock(h.at, true)}</td>
                    <td>
                      <span className="swatch" style={{ background: COLOR[h.app] }} aria-hidden="true" />
                      {h.app}
                    </td>
                    <td className="route">
                      <b>{h.method}</b> {h.route}
                      {h.kind !== 'api' && <span className="kind">{KIND[h.kind]}</span>}
                    </td>
                    <td>
                      <span className={`code ${statusClass(h.status)}`}>{h.status === 499 ? '499 left' : h.status}</span>
                    </td>
                    <td className="num">{ms(h.ms)}</td>
                  </tr>
                ))}
                {!log.length && (
                  <tr>
                    <td colSpan={5} className="muted">
                      No requests in the last hour. Open HunarGo or HunarPass in another tab and they appear here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mon-card">
          <h2>Busiest routes</h2>
          <p className="muted small">Last 15 minutes.</p>
          <div className="mon-scroll">
            <table>
              <thead>
                <tr>
                  <th>Route</th>
                  <th className="num">Requests</th>
                  <th className="num">Failed</th>
                  <th className="num">Avg</th>
                  <th className="num">P95</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((r) => (
                  <tr key={`${r.app} ${r.method} ${r.route}`}>
                    <td className="route">
                      <span className="swatch" style={{ background: COLOR[r.app] }} title={r.app} aria-label={r.app} />
                      <b>{r.method}</b> {r.route}
                    </td>
                    <td className="num">{n(r.requests)}</td>
                    <td className={`num ${r.failed ? 'has-failed' : ''}`}>{n(r.failed)}</td>
                    <td className="num">{ms(r.avgMs)}</td>
                    <td className="num">{ms(r.p95Ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="mon-health" aria-label="Server health">
        {data.apps.map((a) =>
          up(a) ? (
            <div key={a.app} className="mon-card">
              <h2>
                <span className="swatch" style={{ background: COLOR[a.app] }} aria-hidden="true" />
                {a.app} server
              </h2>
              <dl>
                <dt>Up for</dt>
                <dd>{since(a.health.uptimeS)}</dd>
                <dt>Requests since start</dt>
                <dd>
                  {n(a.sinceStart.requests)}, {n(a.sinceStart.failed)} failed
                </dd>
                <dt>Response time, last 5 min</dt>
                <dd>
                  P50 {ms(a.last5Minutes.p50Ms)}, P95 {ms(a.last5Minutes.p95Ms)}, P99 {ms(a.last5Minutes.p99Ms)}, slowest {ms(a.last5Minutes.maxMs)}
                </dd>
                <dt>Status codes, last 5 min</dt>
                <dd>
                  {Object.entries(a.byStatus)
                    .map(([k, v]) => `${k} ${n(v)}`)
                    .join(', ')}
                </dd>
                <dt>Traffic, last 5 min</dt>
                <dd>
                  {n(a.byKind.api)} API, {n(a.byKind.page)} pages, {n(a.byKind.asset)} files, {n(a.byKind.bridge)} from the other app
                </dd>
                <dt>Memory</dt>
                <dd>
                  {a.health.rssMb} MB ({a.health.heapMb} MB heap)
                </dd>
                <dt>Event-loop delay, P99</dt>
                <dd>{ms(a.health.eventLoopP99Ms)}</dd>
              </dl>
            </div>
          ) : (
            <div key={a.app} className="mon-card is-down">
              <h2>{a.app} server</h2>
              <p>
                Not answering: {a.error}. HunarGo keeps working on its own; cards are re-checked when HunarPass is back.
              </p>
            </div>
          ),
        )}
      </section>
    </div>
  );
}

const KIND: Record<Hit['kind'], string> = { api: 'API', page: 'page', asset: 'file', bridge: 'from the other app' };
const rowKey = (app: string, h: Hit) => `${app}|${h.at}|${h.method}|${h.route}|${h.status}|${h.ms}`;

function Tile({ label, value, note, alert, children }: { label: string; value: string; note: string; alert?: boolean; children: ReactNode }) {
  return (
    <div className={`mon-tile ${alert ? 'alert' : ''}`}>
      <h2>{label}</h2>
      <p className="big">{value}</p>
      <p className="muted small">{note}</p>
      {children}
    </div>
  );
}

function Split({ apps, of }: { apps: Snap[]; of: (a: Snap) => string }) {
  return (
    <ul className="split">
      {apps.map((a) => (
        <li key={a.app}>
          <span className="swatch" style={{ background: COLOR[a.app] }} aria-hidden="true" />
          {a.app} <b>{of(a)}</b>
        </li>
      ))}
    </ul>
  );
}

function Legend({ apps }: { apps: Snap[] }) {
  return (
    <ul className="mon-legend" aria-label="Chart colours">
      {apps.map((a) => (
        <li key={a.app}>
          <span className="swatch" style={{ background: COLOR[a.app] }} aria-hidden="true" />
          {a.app}
        </li>
      ))}
    </ul>
  );
}

type Series = { name: string; color: string; values: number[] };
const W = 520;
const H = 170;
const PAD = { l: 48, r: 8, t: 10, b: 24 };

// A scale top that lands on a readable number.
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? 10 * p) as number;
}

function MinuteChart({ title, times, series, kind, format }: { title: string; times: number[]; series: Series[]; kind: 'stack' | 'line'; format: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const count = times.length || 1;
  const step = (W - PAD.l - PAD.r) / count;
  const totals = times.map((_, i) => (kind === 'stack' ? series.reduce((t, s) => t + (s.values[i] ?? 0), 0) : Math.max(0, ...series.map((s) => s.values[i] ?? 0))));
  const top = niceMax(Math.max(0, ...totals));
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / top);
  const x = (i: number) => PAD.l + step * i;
  const ticks = [0, top / 2, top];

  return (
    <figure className="mon-chart">
      <figcaption>{title}</figcaption>
      <div className="mon-plot" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, last 30 minutes. The table below the charts has the same numbers.`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className="axis">
                {format(t)}
              </text>
            </g>
          ))}
          {times.map((t, i) =>
            i % 5 === (times.length - 1) % 5 ? (
              <text key={t} x={x(i) + step / 2} y={H - 6} textAnchor="middle" className="axis">
                {i === times.length - 1 ? 'now' : clock(t)}
              </text>
            ) : null,
          )}
          {hover !== null && <rect x={x(hover)} y={PAD.t} width={step} height={H - PAD.t - PAD.b} className="hover-band" />}
          {kind === 'stack'
            ? times.map((_, i) => {
                let base = 0;
                const parts = series.filter((s) => (s.values[i] ?? 0) > 0);
                return parts.map((s, k) => {
                  const v = s.values[i]!;
                  const y0 = y(base);
                  base += v;
                  const y1 = y(base);
                  // 2px surface gap between stacked segments; only the top segment gets rounded corners.
                  const h = Math.max(1, y0 - y1 - (k > 0 ? 2 : 0));
                  return <path key={s.name} d={bar(x(i) + 1, y1, Math.max(1, step - 2), h, k === parts.length - 1)} fill={s.color} />;
                });
              })
            : series.map((s) => (
                <g key={s.name}>
                  <polyline points={s.values.map((v, i) => `${x(i) + step / 2},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
                  {hover !== null && <circle cx={x(hover) + step / 2} cy={y(s.values[hover] ?? 0)} r={4.5} fill={s.color} className="dot" />}
                </g>
              ))}
          {times.map((t, i) => (
            <rect key={t} x={x(i)} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {hover !== null && (
          <div className="mon-tip" style={{ left: `${((x(hover) + step / 2) / W) * 100}%` }} role="status">
            <b>{hover === times.length - 1 ? 'This minute so far' : clock(times[hover]!)}</b>
            {series.map((s) => (
              <span key={s.name}>
                <i className="swatch" style={{ background: s.color }} aria-hidden="true" />
                {s.name} {format(s.values[hover] ?? 0)}
              </span>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}

// A bar anchored to the baseline, with 4px rounded corners on the data end only.
function bar(x: number, y: number, w: number, h: number, roundTop: boolean) {
  const r = roundTop ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}
