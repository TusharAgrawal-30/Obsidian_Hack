import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { issues } from './catalog.ts';

const Step = z.object({ id: z.string(), rubric: z.string(), en: z.string(), hi: z.string() });
const Rubric = z.object({
  id: z.string(),
  trade: z.string(),
  task: z.string(),
  taskHi: z.string(),
  covers: z.array(z.string()).min(1),
  gated: z.array(z.string()),
  steps: z.array(Step).min(1),
});
const SetuFile = z
  .object({ rubrics: z.array(Rubric) })
  .refine((f) => f.rubrics.every((r) => r.covers.every((id) => issues.get(id)?.trade === r.trade)), 'rubric covers an issue of another trade')
  .refine((f) => f.rubrics.every((r) => r.gated.every((id) => r.covers.includes(id))), 'gated issue not covered')
  .refine((f) => new Set(f.rubrics.flatMap((r) => r.covers)).size === f.rubrics.flatMap((r) => r.covers).length, 'issue in two rubrics');

export type SetuRubric = z.infer<typeof Rubric>;

// Checked at startup, like the price catalog.
export const setu = SetuFile.parse(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'catalog', 'setu.json'), 'utf8')));
export const rubrics = new Map(setu.rubrics.map((r) => [r.id, r]));

// The HunarPass rubric a catalog issue exercises, if any.
export function rubricFor(issueId: string): SetuRubric | null {
  return setu.rubrics.find((r) => r.covers.includes(issueId)) ?? null;
}

// The rubric a worker must hold a live card for before this job can reach them.
export function gateFor(issueId: string): string | null {
  return setu.rubrics.find((r) => r.gated.includes(issueId))?.id ?? null;
}
