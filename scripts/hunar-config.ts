// Where the two apps listen when they run together. Shared by `npm run hunar` and `npm run hunar:seed`,
// because a seeded card records the HunarPass address that issued it and must match the running server.
import { join } from 'node:path';

export const ROOT = join(import.meta.dirname, '..');
export const GO_DIR = join(ROOT, 'hunargo');
export const PASS_PORT = Number(process.env.PASS_PORT ?? 8787);
export const GO_PORT = Number(process.env.GO_PORT ?? 8790);
export const PASS_URL = `http://localhost:${PASS_PORT}`;
export const GO_URL = `http://localhost:${GO_PORT}`;
