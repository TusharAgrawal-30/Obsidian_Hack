import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { configProblems } from './config.ts';
import { SECURITY_HEADERS } from './headers.ts';
import { apiRoutes, errorHandler, mediaRoutes } from './routes.ts';
import { HUNARGO_PUBLIC_URL, setuRoutes } from './setu.ts';
import { createMonitor } from './monitor.ts';
import { assets } from './assets.ts';

const problems = configProblems(process.env);
if (problems.length) throw new Error(`HunarPass cannot start: ${problems.join('; ')}`);

const WEB_DIST = join(import.meta.dirname, '..', 'web', 'dist');

export const app = express();
// Times every request, for the live monitor (/api/metrics, shown on HunarGo's /monitor page).
export const monitor = createMonitor('HunarPass');
app.use(monitor.middleware);
app.disable('x-powered-by');
// Behind Vercel's proxy, so req.secure and req.protocol follow the original HTTPS request.
app.set('trust proxy', true);
app.use((_req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
});
// Setu, the bridge to HunarGo, sits beside the main API so it can be read and removed on its own.
app.use('/api/setu', setuRoutes());
app.get('/api/metrics', (_req, res) => {
  res.set('Cache-Control', 'no-store').json(monitor.snapshot());
});
// One dashboard shows both apps; it lives on HunarGo.
app.get('/monitor', (_req, res, next) => (HUNARGO_PUBLIC_URL ? res.redirect(302, `${HUNARGO_PUBLIC_URL}/monitor`) : next()));
app.use('/api', apiRoutes());
app.use('/media', mediaRoutes());

if (existsSync(WEB_DIST)) {
  app.use(assets(WEB_DIST));
  app.use(express.static(WEB_DIST));
  app.get('/{*page}', (_req, res) => res.sendFile(join(WEB_DIST, 'index.html')));
}

app.use(errorHandler);
