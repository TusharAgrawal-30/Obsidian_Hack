import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMonitor, kindOf, percentile, routeOf, totals, type Hit } from './monitor.ts';

const hit = (at: number, status = 200, ms = 10, extra: Partial<Hit> = {}): Hit => ({
  at,
  method: 'GET',
  route: '/api/setup',
  status,
  ms,
  kind: 'api',
  device: 'd1',
  ...extra,
});

test('routes lose ids, phone numbers and tokens', () => {
  assert.equal(routeOf('/api/jobs/j_8f2k1/xray/strip'), '/api/jobs/:id/xray/strip');
  assert.equal(routeOf('/c/c_demo00ramesh'), '/c/:id');
  // A random id with no digit in it.
  assert.equal(routeOf('/api/jobs/j_KxPq-RtYzAbC/confirm'), '/api/jobs/:id/confirm');
  assert.equal(routeOf('/f/f_abcdefghijkl'), '/f/:id');
  assert.equal(routeOf('/api/jobs/:id/xray/no_leak'.replace(':id', 'j_AAAAAAAAAAAA')), '/api/jobs/:id/xray/no_leak');
  assert.equal(routeOf('/api/customers/9900000001'), '/api/customers/:id');
  assert.equal(routeOf('/assets/index-CLbNi2H1.js'), '/assets/:file');
  assert.equal(routeOf('/api/worker/setu'), '/api/worker/setu');
  assert.equal(routeOf('/'), '/');
});

test('requests are sorted into API, pages, files and the other app', () => {
  assert.equal(kindOf('/api/setup', 'Mozilla/5.0'), 'api');
  assert.equal(kindOf('/w', 'Mozilla/5.0'), 'page');
  assert.equal(kindOf('/icon.svg', 'Mozilla/5.0'), 'asset');
  assert.equal(kindOf('/api/keys', 'node'), 'bridge');
});

test('failed means any 4xx or 5xx; P95 is the nearest rank', () => {
  const t = totals([hit(1, 200, 10), hit(2, 404, 20), hit(3, 500, 30), hit(4, 201, 40)]);
  assert.equal(t.requests, 4);
  assert.equal(t.failed, 2);
  assert.equal(t.serverErrors, 1);
  assert.equal(t.errorRate, 50);
  assert.equal(t.avgMs, 25);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 100], 0.95), 19);
  assert.deepEqual(totals([]), { requests: 0, failed: 0, serverErrors: 0, errorRate: 0, avgMs: 0, p95Ms: 0 });
});

test('the snapshot counts only what was recorded, by minute and by device', () => {
  const m = createMonitor('Test', 'salt');
  const now = Date.UTC(2026, 11, 2, 10, 30, 30);
  m.record(hit(now - 10 * 60_000, 200, 5, { device: 'old' }));
  m.record(hit(now - 3 * 60_000, 500, 50, { device: 'a' }));
  m.record(hit(now - 20_000, 200, 10, { device: 'a' }));
  m.record(hit(now - 10_000, 401, 30, { device: 'b', route: '/api/worker/login', method: 'POST' }));
  m.record(hit(now - 5_000, 200, 2, { device: null, kind: 'bridge' }));
  const s = m.snapshot(now);
  assert.equal(s.lastMinute.requests, 3);
  assert.equal(s.lastMinute.failed, 1);
  assert.equal(s.last5Minutes.requests, 4);
  assert.equal(s.last5Minutes.serverErrors, 1);
  assert.equal(s.sinceStart.requests, 5);
  assert.equal(s.minutes.length, 30);
  assert.equal(s.minutes.at(-1)!.t, Date.UTC(2026, 11, 2, 10, 30));
  assert.equal(s.minutes.reduce((t, x) => t + x.requests, 0), 5);
  assert.deepEqual(s.activeDevices, { lastMinute: 2, last5Minutes: 2 });
  assert.equal(s.byKind.bridge, 1);
  assert.equal(s.byStatus['4xx'], 1);
  assert.equal(s.recent[0]!.kind, 'bridge');
  assert.ok(s.recent.every((h) => !('device' in h)));
  assert.ok(s.routes.some((r) => r.route === '/api/worker/login' && r.failed === 1));
});
