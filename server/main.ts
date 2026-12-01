import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { apiRoutes, errorHandler, mediaRoutes } from './routes.ts';
import { scribeConfigured } from './scribe.ts';

const PORT = Number(process.env.PORT ?? 8787);
const WEB_DIST = join(import.meta.dirname, '..', 'web', 'dist');

const app = express();
app.disable('x-powered-by');
app.use('/api', apiRoutes());
app.use('/media', mediaRoutes());

if (existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get('/{*page}', (_req, res) => res.sendFile(join(WEB_DIST, 'index.html')));
}

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`HunarPass on http://localhost:${PORT}`);
  console.log(scribeConfigured() ? 'Spoken-code check: on (ElevenLabs Scribe)' : 'Spoken-code check: off (no ELEVENLABS_API_KEY)');
});
