import { z } from 'zod';

const text = z.string().trim().min(1);

export const rubricSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    trade: text,
    task: text,
    setup: text,
    // No trade assessor has reviewed the steps yet. Cards from a draft say so.
    draft: z.boolean(),
    steps: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z0-9_]+$/),
          label: text,
          critical: z.boolean(),
          physicalTest: z.boolean(),
        }),
      )
      .min(1),
    // Hindi for the screens the worker sees. The signed card keeps the English.
    hi: z.object({ trade: text, task: text, setup: text, steps: z.record(z.string(), text) }),
  })
  .refine(
    (r) => r.steps.every((s) => r.hi.steps[s.id]) && Object.keys(r.hi.steps).length === r.steps.length,
    'Every step needs exactly one Hindi label',
  );

export type Rubric = z.infer<typeof rubricSchema>;
