import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SECURITY_HEADERS } from './headers.ts';
import { apiRoutes, errorHandler } from './routes.ts';

const WEB_DIST = join(import.meta.dirname, '..', 'web', 'dist');

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use((_req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
});
app.use('/api', apiRoutes());

if (existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get('/{*page}', (_req, res) => res.sendFile(join(WEB_DIST, 'index.html')));
}

app.use(errorHandler);
