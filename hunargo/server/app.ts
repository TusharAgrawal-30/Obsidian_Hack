import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SECURITY_HEADERS } from './headers.ts';
import { apiRoutes, errorHandler } from './routes.ts';
import { assets } from './assets.ts';
import { dashboardRoute } from './dashboard.ts';
import { createMonitor } from './monitor.ts';

const WEB_DIST = join(import.meta.dirname, '..', 'web', 'dist');

export const app = express();
// Times every request, for the live monitor: /api/metrics (this app) and /api/monitor (both apps, /monitor page).
export const monitor = createMonitor('HunarGo');
app.use(monitor.middleware);
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use((_req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
});
app.get('/api/metrics', (_req, res) => {
  res.set('Cache-Control', 'no-store').json(monitor.snapshot());
});
app.get('/api/monitor', dashboardRoute(() => monitor.snapshot()));
app.use('/api', apiRoutes());

if (existsSync(WEB_DIST)) {
  app.use(assets(WEB_DIST));
  app.use(express.static(WEB_DIST));
  app.get('/{*page}', (_req, res) => res.sendFile(join(WEB_DIST, 'index.html')));
}

app.use(errorHandler);
