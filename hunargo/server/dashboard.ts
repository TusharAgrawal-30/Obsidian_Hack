// GET /api/monitor: the live numbers for the /monitor page, for both apps.
//
// HunarGo's own snapshot plus HunarPass's, read server to server from HUNARPASS_URL/api/metrics (no
// redirects, 3-second limit). A phone that used both apps counts once in the combined device total, when
// both servers share MONITOR_SALT (npm run hunar sets it); the keyed device hashes never reach the browser.
import type { Request, Response } from 'express';
import type { Snapshot } from './monitor.ts';
import { HUNARPASS_URL } from './passcard.ts';

type Down = { app: string; down: true; error: string };
type Shown = Omit<Snapshot, 'deviceKeys'> | Down;

async function passSnapshot(): Promise<Snapshot | Down | null> {
  if (!HUNARPASS_URL) return null;
  try {
    const res = await fetch(`${HUNARPASS_URL}/api/metrics`, { redirect: 'error', signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { app: 'HunarPass', down: true, error: `HTTP ${res.status}` };
    return (await res.json()) as Snapshot;
  } catch (err) {
    return { app: 'HunarPass', down: true, error: err instanceof Error && err.name === 'TimeoutError' ? 'no answer in 3 s' : 'unreachable' };
  }
}

export function dashboardRoute(own: () => Snapshot) {
  return async (_req: Request, res: Response) => {
    const go = own();
    const pass = await passSnapshot();
    const snapshots = [go, ...(pass && !('down' in pass) ? [pass] : [])];
    const union = (pick: (s: Snapshot) => string[]) => new Set(snapshots.flatMap(pick)).size;
    const apps: Shown[] = [go, ...(pass ? [pass] : [])].map((s) => {
      if ('down' in s) return s;
      const { deviceKeys: _keys, ...shown } = s;
      return shown;
    });
    res.set('Cache-Control', 'no-store').json({
      now: Date.now(),
      apps,
      // Devices seen in the last 5 minutes across both apps, each phone or browser once.
      activeDevices: union((s) => s.deviceKeys),
    });
  };
}
