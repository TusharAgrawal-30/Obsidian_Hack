// Live request monitoring, counted from the requests this server actually handles.
//
// Every request is timed from arrival until its response finishes, then kept in memory for an hour:
// method, route (ids replaced by :id), status, duration, and an anonymous device key. Nothing here is
// entered by hand or simulated. The device key is a keyed hash of the IP address and browser, so the
// metrics never carry an IP address, a name, a phone number or an id.
//
// The same file is used by HunarPass and HunarGo. GET /api/metrics returns the snapshot; HunarGo's /monitor
// page shows both apps together. Requests for the metrics themselves are not counted, so watching the
// dashboard does not move its numbers.
import { createHmac, randomBytes } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { NextFunction, Request, Response } from 'express';

export type Kind = 'api' | 'page' | 'asset' | 'bridge';
export type Hit = { at: number; method: string; route: string; status: number; ms: number; kind: Kind; device: string | null };

export type Totals = { requests: number; failed: number; serverErrors: number; errorRate: number; avgMs: number; p95Ms: number };
export type Minute = Totals & { t: number };
export type RouteStat = { method: string; route: string; requests: number; failed: number; avgMs: number; p95Ms: number };

export type Snapshot = {
  app: string;
  now: number;
  startedAt: number;
  // Counted over the last 60 seconds, the last 5 minutes, and since the server started.
  lastMinute: Totals;
  last5Minutes: Totals & { p50Ms: number; p99Ms: number; maxMs: number };
  sinceStart: { requests: number; failed: number };
  // One entry per clock minute, oldest first; the last one is the minute in progress.
  minutes: Minute[];
  activeDevices: { lastMinute: number; last5Minutes: number };
  // Keyed hashes, only so HunarGo can count a phone using both apps once. Removed before the browser sees them.
  deviceKeys: string[];
  byKind: Record<Kind, number>;
  byStatus: Record<'2xx' | '3xx' | '4xx' | '5xx', number>;
  routes: RouteStat[];
  recent: Omit<Hit, 'device'>[];
  health: { uptimeS: number; rssMb: number; heapMb: number; eventLoopP99Ms: number; node: string };
};

const MINUTE = 60_000;
const KEEP_MS = 60 * MINUTE;
const MAX_HITS = 100_000;
export const NOT_COUNTED = new Set(['/api/metrics', '/api/monitor', '/api/hub']);

// '/api/jobs/j_8f2k1/xray/strip' -> '/api/jobs/:id/xray/strip'. Both apps' ids are a short prefix and random
// characters (j_KxPq-RtYzAbC), which may hold no digit; phone numbers carry digits; tokens are long.
const ID = /^[a-z]{1,3}_[\w-]{6,}$/;
export function routeOf(path: string): string {
  if (path.startsWith('/assets/')) return '/assets/:file';
  if (path.startsWith('/media/')) return '/media/:file';
  const route = path
    .split('/')
    .map((seg) => (seg && (/\d/.test(seg) || ID.test(seg) || seg.length > 24) ? ':id' : seg))
    .join('/');
  return (route || '/').slice(0, 80);
}

export function kindOf(path: string, userAgent: string): Kind {
  // The other app's server (Node's fetch) checking keys, cards and field records.
  if (/^(node|undici)\b/i.test(userAgent)) return 'bridge';
  if (path.startsWith('/api/')) return 'api';
  if (path.startsWith('/assets/') || /\.[a-z0-9]{2,5}$/i.test(path)) return 'asset';
  return 'page';
}

export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;
}

const round = (n: number) => Math.round(n * 10) / 10;

export function totals(hits: Hit[]): Totals {
  const ms = hits.map((h) => h.ms).sort((a, b) => a - b);
  const failed = hits.filter((h) => h.status >= 400).length;
  return {
    requests: hits.length,
    failed,
    serverErrors: hits.filter((h) => h.status >= 500).length,
    errorRate: hits.length ? round((failed / hits.length) * 100) : 0,
    avgMs: ms.length ? round(ms.reduce((a, b) => a + b, 0) / ms.length) : 0,
    p95Ms: round(percentile(ms, 0.95)),
  };
}

export function createMonitor(app: string, salt = process.env.MONITOR_SALT || randomBytes(16).toString('hex')) {
  const startedAt = Date.now();
  let hits: Hit[] = [];
  let sinceStart = { requests: 0, failed: 0 };
  let prunedAt = 0;
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();

  const deviceOf = (ip: string, ua: string) => createHmac('sha256', salt).update(`${ip}|${ua}`).digest('hex').slice(0, 16);

  function record(hit: Hit) {
    hits.push(hit);
    sinceStart = { requests: sinceStart.requests + 1, failed: sinceStart.failed + (hit.status >= 400 ? 1 : 0) };
    if (hits.length > MAX_HITS || hit.at - prunedAt > MINUTE) {
      hits = hits.filter((h) => h.at >= hit.at - KEEP_MS).slice(-MAX_HITS);
      prunedAt = hit.at;
    }
  }

  function middleware(req: Request, res: Response, next: NextFunction) {
    // Read on arrival: inside a mounted router Express shortens req.path ('/api/setup' becomes '/setup').
    const path = req.path;
    if (NOT_COUNTED.has(path)) return next();
    const start = process.hrtime.bigint();
    let done = false;
    const finish = (status: number) => {
      if (done) return;
      done = true;
      const ua = String(req.headers['user-agent'] ?? '');
      const kind = kindOf(path, ua);
      record({
        at: Date.now(),
        method: req.method,
        route: routeOf(path),
        status,
        ms: round(Number(process.hrtime.bigint() - start) / 1e6),
        kind,
        device: kind === 'bridge' ? null : deviceOf(req.ip ?? '', ua),
      });
    };
    res.on('finish', () => finish(res.statusCode));
    // The visitor left before the answer was sent: counted as failed (499, as nginx calls it).
    res.on('close', () => finish(res.writableFinished ? res.statusCode : 499));
    next();
  }

  function snapshot(now = Date.now()): Snapshot {
    const recent = hits.filter((h) => h.at > now - KEEP_MS);
    const in1 = recent.filter((h) => h.at > now - MINUTE);
    const in5 = recent.filter((h) => h.at > now - 5 * MINUTE);
    const in15 = recent.filter((h) => h.at > now - 15 * MINUTE);
    const ms5 = in5.map((h) => h.ms).sort((a, b) => a - b);

    const thisMinute = Math.floor(now / MINUTE) * MINUTE;
    const minutes: Minute[] = [];
    for (let t = thisMinute - 29 * MINUTE; t <= thisMinute; t += MINUTE) {
      minutes.push({ t, ...totals(recent.filter((h) => h.at >= t && h.at < t + MINUTE)) });
    }

    const groups = new Map<string, Hit[]>();
    for (const h of in15) {
      const key = `${h.method} ${h.route}`;
      const g = groups.get(key);
      if (g) g.push(h);
      else groups.set(key, [h]);
    }
    const routes = [...groups.values()]
      .map((g) => {
        const t = totals(g);
        return { method: g[0]!.method, route: g[0]!.route, requests: t.requests, failed: t.failed, avgMs: t.avgMs, p95Ms: t.p95Ms };
      })
      .sort((a, b) => b.requests - a.requests || b.failed - a.failed)
      .slice(0, 12);

    const devices = (hs: Hit[]) => new Set(hs.map((h) => h.device).filter((d): d is string => d !== null));
    const count = <K extends string>(keys: readonly K[], of: (h: Hit) => K) =>
      Object.fromEntries(keys.map((k) => [k, in5.filter((h) => of(h) === k).length])) as Record<K, number>;
    const mem = process.memoryUsage();

    return {
      app,
      now,
      startedAt,
      lastMinute: totals(in1),
      last5Minutes: { ...totals(in5), p50Ms: round(percentile(ms5, 0.5)), p99Ms: round(percentile(ms5, 0.99)), maxMs: round(ms5.at(-1) ?? 0) },
      sinceStart,
      minutes,
      activeDevices: { lastMinute: devices(in1).size, last5Minutes: devices(in5).size },
      deviceKeys: [...devices(in5)],
      byKind: count(['api', 'page', 'asset', 'bridge'] as const, (h) => h.kind),
      byStatus: count(['2xx', '3xx', '4xx', '5xx'] as const, (h) => (h.status >= 500 ? '5xx' : h.status >= 400 ? '4xx' : h.status >= 300 ? '3xx' : '2xx')),
      routes,
      recent: recent
        .slice(-40)
        .reverse()
        .map(({ device: _device, ...h }) => h),
      health: {
        uptimeS: Math.round((now - startedAt) / 1000),
        rssMb: Math.round(mem.rss / 2 ** 20),
        heapMb: Math.round(mem.heapUsed / 2 ** 20),
        eventLoopP99Ms: round(loop.percentile(99) / 1e6),
        node: process.version,
      },
    };
  }

  // Event-loop delay over the last minute, not since start.
  setInterval(() => loop.reset(), MINUTE).unref();

  return { middleware, snapshot, record };
}
