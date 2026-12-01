import { z } from 'zod';
import { aiConfigured, askJson, type GeminiSchema } from './gemini.ts';
import type { Mark } from './domain/setu.ts';
import type { SetuRubric } from './setu.ts';

// The same three marks a HunarPass assessor gives a test-day video frame.
const SCHEMA: GeminiSchema = {
  type: 'OBJECT',
  required: ['mark', 'noteEn', 'noteHi'],
  propertyOrdering: ['mark', 'noteEn', 'noteHi'],
  properties: {
    mark: { type: 'STRING', enum: ['done', 'not_done', 'cant_tell'] },
    noteEn: { type: 'STRING' },
    noteHi: { type: 'STRING' },
  },
};

const Answer = z.object({ mark: z.enum(['done', 'not_done', 'cant_tell']), noteEn: z.string().max(300), noteHi: z.string().max(300) });

const SYSTEM = [
  'You are a co-assessor for HunarPass, a practical skills test for tradespeople in India.',
  'A tradesperson on a real repair job in a customer\'s home has photographed one step of their work before closing it up.',
  'Judge only that one step from the photo, with the same marks a HunarPass assessor uses:',
  'done: the photo clearly shows the step done to the standard; not_done: it clearly shows the step missing or done unsafely;',
  'cant_tell: the photo does not show enough to judge. When unsure, answer cant_tell. Never guess done.',
  'noteEn is one short sentence for the customer saying what the photo shows; noteHi is the same in simple Hindi (Devanagari).',
  'If you see a safety danger (bare live copper, water near wiring), mark not_done and say so plainly.',
].join('\n');

// Advice only: null means no key, no answer in time, or a block. The photo is then kept unmarked.
export async function premark(photo: Buffer, rubric: SetuRubric, step: SetuRubric['steps'][number]): Promise<{ mark: Mark; note: string; noteHi: string } | null> {
  if (!aiConfigured()) return null;
  const text = `HunarPass task: ${rubric.task}
Rubric step: ${step.rubric}
On this home job, the photo should show: ${step.en}`;
  const raw = await askJson('premark', SYSTEM, photo, text, SCHEMA);
  const a = Answer.safeParse(raw);
  if (!a.success) return null;
  return { mark: a.data.mark, note: a.data.noteEn, noteHi: a.data.noteHi };
}
