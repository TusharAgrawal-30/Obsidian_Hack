import { z } from 'zod';
import { catalog, issues } from './catalog.ts';
import { aiConfigured, askJson, MODEL, type GeminiSchema } from './gemini.ts';
import type { Diagnosis } from './store.ts';

export { MODEL };
export const diagnoseConfigured = aiConfigured;

// The model may only pick an issue from the catalog. Prices always come from the catalog, never the model.
const SCHEMA: GeminiSchema = {
  type: 'OBJECT',
  required: ['issueId', 'confidence', 'noteEn', 'noteHi'],
  propertyOrdering: ['issueId', 'confidence', 'noteEn', 'noteHi'],
  properties: {
    issueId: { type: 'STRING', enum: catalog.issues.map((i) => i.id) },
    confidence: { type: 'NUMBER' },
    noteEn: { type: 'STRING' },
    noteHi: { type: 'STRING' },
  },
};

const Answer = z.object({
  issueId: z.string().refine((id) => issues.has(id)),
  confidence: z.number().min(0).max(1),
  noteEn: z.string().max(300),
  noteHi: z.string().max(300),
});

const SYSTEM = [
  'You help a household in India describe a home repair to a local tradesperson before anyone visits.',
  'Look at the photo and the household\'s note, then pick the single closest issue from this catalog.',
  'If nothing fits well, pick the "other_*" issue for the most likely trade and give a low confidence.',
  'confidence is 0 to 1. noteEn is one short sentence for the worker about what you see and what to bring;',
  'noteHi is the same sentence in simple Hindi (Devanagari). Never quote a price. Never tell the household to',
  'attempt electrical or gas work themselves.',
  '',
  'Catalog (id: trade: description):',
  ...catalog.issues.map((i) => `${i.id}: ${i.trade}: ${i.en}`),
].join('\n');

// Null means: no key, no answer in time, or a block. The customer then picks from the list.
export async function diagnose(photo: Buffer | null, note: string): Promise<Diagnosis | null> {
  if (!diagnoseConfigured() || (!photo && !note.trim())) return null;
  const raw = await askJson('diagnose', SYSTEM, photo, `Household's note: ${note.trim() || '(none)'}`, SCHEMA);
  const answer = Answer.safeParse(raw);
  if (!answer.success) {
    if (raw !== null) console.error('diagnose: answer did not fit the catalog');
    return null;
  }
  const a = answer.data;
  return { source: 'ai', issueId: a.issueId, confidence: a.confidence, note: a.noteEn, noteHi: a.noteHi };
}
