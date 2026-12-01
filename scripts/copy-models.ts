import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// The face models are served from our own site so the browser fetches nothing from a CDN.
const from = join('node_modules', '@vladmandic', 'human', 'models');
const to = join('web', 'public', 'models');
mkdirSync(to, { recursive: true });
for (const model of ['blazeface', 'facemesh', 'faceres']) {
  for (const ext of ['json', 'bin']) copyFileSync(join(from, `${model}.${ext}`), join(to, `${model}.${ext}`));
}
