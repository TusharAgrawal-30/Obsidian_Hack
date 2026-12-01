import { useState } from 'react';
import { api, type Point } from '../api.ts';
import { DEMO_CENTER } from '../device.ts';
import { usePoll } from '../hooks.ts';
import { useT } from '../i18n.ts';
import { tradeIcon } from '../ui.tsx';

type OpsData = {
  workers: { id: string; name: string; trades: string[]; at: Point; online: boolean; busy: boolean; verified: boolean }[];
  jobs: { id: string; status: string; trade: string; at: Point; workerId: string | null; pinged: string[]; radiusKm: number | null }[];
  receiptsToday: number;
};

const SIZE = 800;
const SPAN_KM = 4.5; // half-width of the map

// Flat projection around the demo point: fine at neighbourhood scale.
function project(p: Point): [number, number] {
  const kmX = (p.lng - DEMO_CENTER.lng) * 111.32 * Math.cos((DEMO_CENTER.lat * Math.PI) / 180);
  const kmY = (p.lat - DEMO_CENTER.lat) * 110.57;
  return [SIZE / 2 + (kmX / SPAN_KM) * (SIZE / 2), SIZE / 2 - (kmY / SPAN_KM) * (SIZE / 2)];
}
const kmToPx = (km: number) => (km / SPAN_KM) * (SIZE / 2);

const JOB_COLOR: Record<string, string> = { pinging: '#ffb020', assigned: '#2457c5', arrived: '#2457c5', awaiting_confirm: '#1f9d5b' };

// The demo's live map: who is online, which job is pinging whom, and how far the search has widened.
export function Ops() {
  const { t } = useT();
  const [data, setData] = useState<OpsData | null>(null);
  usePoll(async () => {
    try {
      setData(await api<OpsData>('GET', '/ops'));
    } catch {
      /* keep last frame */
    }
  }, 1500);

  const byId = new Map(data?.workers.map((w) => [w.id, w]) ?? []);
  const online = data?.workers.filter((w) => w.online).length ?? 0;
  return (
    <>
      <h1>{t('live_map')}</h1>
      <div className="ops-grid">
        <svg className="ops-map" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={t('live_map')}>
          {[1, 2, 4].map((r) => (
            <circle key={r} cx={SIZE / 2} cy={SIZE / 2} r={kmToPx(r)} fill="none" stroke="#d6cab8" strokeDasharray="4 6" />
          ))}
          {[1, 2, 4].map((r) => (
            <text key={`l${r}`} x={SIZE / 2 + 4} y={SIZE / 2 - kmToPx(r) - 4} fontSize="14" fill="#9a8f82">
              {r} km
            </text>
          ))}
          {data?.jobs.map((j) => {
            const [x, y] = project(j.at);
            return (
              <g key={j.id}>
                {j.radiusKm !== null && <circle cx={x} cy={y} r={kmToPx(j.radiusKm)} fill="rgba(255,176,32,0.08)" stroke="#ffb020" strokeWidth={2} />}
                {j.pinged.map((wid) => {
                  const w = byId.get(wid);
                  if (!w) return null;
                  const [wx, wy] = project(w.at);
                  return <line key={wid} x1={x} y1={y} x2={wx} y2={wy} stroke="#ffb020" strokeWidth={3} strokeDasharray="8 6" />;
                })}
                {j.workerId &&
                  byId.get(j.workerId) &&
                  (() => {
                    const [wx, wy] = project(byId.get(j.workerId)!.at);
                    return <line x1={x} y1={y} x2={wx} y2={wy} stroke="#2457c5" strokeWidth={3} />;
                  })()}
                <rect x={x - 12} y={y - 12} width={24} height={24} rx={6} fill={JOB_COLOR[j.status] ?? '#7a7067'} stroke="#14110f" strokeWidth={2} />
                <text x={x} y={y + 6} fontSize="16" textAnchor="middle">
                  🏠
                </text>
              </g>
            );
          })}
          {data?.workers.map((w) => {
            const [x, y] = project(w.at);
            const fill = !w.online ? '#bfb5a8' : w.busy ? '#2457c5' : '#1f9d5b';
            return (
              <g key={w.id} opacity={w.online ? 1 : 0.6}>
                <circle cx={x} cy={y} r={11} fill={fill} stroke={w.verified ? '#ffb020' : '#fff'} strokeWidth={3} />
                <text x={x + 15} y={y + 5} fontSize="14" fill="#14110f">
                  {w.name} {w.trades.map(tradeIcon).join('')}
                </text>
              </g>
            );
          })}
        </svg>
        <aside className="stack">
          <div className="card center">
            <div className="stat">{online}</div>
            <div className="muted small">{t('online')}</div>
          </div>
          <div className="card center">
            <div className="stat">{data?.jobs.length ?? 0}</div>
            <div className="muted small">{t('ops_live_jobs')}</div>
          </div>
          <div className="card center">
            <div className="stat">{data?.receiptsToday ?? 0}</div>
            <div className="muted small">{t('ops_receipts_today')}</div>
          </div>
          <div className="legend">
            <span>🟢 {t('online')}</span>
            <span>🔵 {t('in_progress')}</span>
            <span>⚪ {t('offline')}</span>
            <span>🟠 {t('pinging')}</span>
          </div>
        </aside>
      </div>
    </>
  );
}
