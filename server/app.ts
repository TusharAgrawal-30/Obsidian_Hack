import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { configProblems } from './config.ts';
import { SECURITY_HEADERS } from './headers.ts';
import { apiRoutes, errorHandler, mediaRoutes } from './routes.ts';
import { setuRoutes } from './setu.ts';

const problems = configProblems(process.env);
if (problems.length) throw new Error(`HunarPass cannot start: ${problems.join('; ')}`);

const WEB_DIST = join(import.meta.dirname, '..', 'web', 'dist');

export const app = express();
app.disable('x-powered-by');
// Behind Vercel's proxy, so req.secure and req.protocol follow the original HTTPS request.
app.set('trust proxy', true);
app.use((_req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
});
// Setu, the bridge to HunarGo, sits beside the main API so it can be read and removed on its own.
app.use('/api/setu', setuRoutes());
app.use('/api', apiRoutes());
app.use('/media', mediaRoutes());

if (existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get('/{*page}', (_req, res) => res.sendFile(join(WEB_DIST, 'index.html')));
}

app.use(errorHandler);
