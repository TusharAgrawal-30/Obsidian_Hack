import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { Word } from './domain/spoken-code.ts';

const responseSchema = z.object({
  words: z.array(z.object({ text: z.string(), start: z.number().optional(), type: z.string().optional() })),
});

export function scribeConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY);
}

export async function transcribe(audioPath: string): Promise<Word[]> {
  const form = new FormData();
  form.append('model_id', 'scribe_v2');
  form.append('file', new Blob([await readFile(audioPath)], { type: 'audio/mpeg' }), 'audio.mp3');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY ?? '' },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Scribe returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const { words } = responseSchema.parse(await res.json());
  return words
    .filter((w) => w.type === undefined || w.type === 'word')
    .map((w) => ({ text: w.text, start: w.start ?? 0 }));
}
