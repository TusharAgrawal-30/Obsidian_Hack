import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const Trade = z.object({ id: z.string(), en: z.string(), hi: z.string() });
const Issue = z.object({
  id: z.string().regex(/^[a-z_]+$/),
  trade: z.string(),
  en: z.string(),
  hi: z.string(),
  min: z.number().int().positive(),
  max: z.number().int().positive(),
  parts: z.string(),
  partsHi: z.string(),
  safety: z.string(),
  safetyHi: z.string(),
});
const Catalog = z
  .object({ trades: z.array(Trade).min(1), issues: z.array(Issue).min(1) })
  .refine((c) => c.issues.every((i) => i.min <= i.max && c.trades.some((t) => t.id === i.trade)), 'bad issue')
  .refine((c) => new Set(c.issues.map((i) => i.id)).size === c.issues.length, 'duplicate issue id');

export type Issue = z.infer<typeof Issue>;
export type Trade = z.infer<typeof Trade>;

// Checked when the server starts, so a bad edit stops it instead of showing wrong prices.
export const catalog = Catalog.parse(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'catalog', 'issues.json'), 'utf8')));
export const issues = new Map(catalog.issues.map((i) => [i.id, i]));
export const tradeIds = new Set(catalog.trades.map((t) => t.id));
