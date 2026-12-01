import { z } from 'zod';

export const rubricSchema = z.object({
  id: z.string(),
  trade: z.string(),
  task: z.string(),
  setup: z.string(),
  steps: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        critical: z.boolean(),
        physicalTest: z.boolean(),
      }),
    )
    .min(1),
});

export type Rubric = z.infer<typeof rubricSchema>;
