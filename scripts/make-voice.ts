// Records the task steps and the worker's instructions as speech, once per language, into web/public/voice. Clips whose text is unchanged are kept,
// so running it again costs nothing. Usage: npm run voice -- [--voice <ElevenLabs voice id>] [--list]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { CHALLENGES } from '../server/domain/live.ts';
import { rubrics } from '../server/rubrics.ts';
import { TEXT } from '../web/src/i18n.ts';

const OUT = join(import.meta.dirname, '..', 'web', 'public', 'voice');
const MANIFEST = join(OUT, 'manifest.json');
const API = 'https://api.elevenlabs.io/v1';
// An Indian voice in this account's library; the multilingual model speaks both English and Hindi with it.
const DEFAULT_VOICE = 'bajNon13EdhNMndG3z05';

const { values } = parseArgs({ options: { voice: { type: 'string', default: DEFAULT_VOICE }, list: { type: 'boolean', default: false } } });
const key = process.env.ELEVENLABS_API_KEY;
if (!key) {
  console.error('ELEVENLABS_API_KEY is not set.');
  process.exit(1);
}

async function listVoices(): Promise<void> {
  const res = await fetch(`${API}/voices`, { headers: { 'xi-api-key': key! } });
  const { voices } = z.object({ voices: z.array(z.object({ voice_id: z.string(), name: z.string() })) }).parse(await res.json());
  for (const v of voices) console.log(`${v.voice_id}  ${v.name}`);
}

const manifest: Record<string, string> = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};

async function speak(text: string): Promise<Buffer> {
  const res = await fetch(`${API}/text-to-speech/${values.voice}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': key!, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Text to speech returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

const PROMPTS = ['step_1', 'step_2', 'step_3', 'step_4', 'step_5', 'step_6', 'step_7'] as const;
const LANGS = ['en', 'hi'] as const;

// Every line the app can speak, as [file path, words].
function lines(): [string, string][] {
  const steps = Object.values(rubrics).flatMap((rubric) =>
    rubric.steps.flatMap((step): [string, string][] => [
      [`${rubric.id}/en/${step.id}.mp3`, step.label],
      [`${rubric.id}/hi/${step.id}.mp3`, rubric.hi.steps[step.id]!],
    ]),
  );
  const prompts = LANGS.flatMap((lang) => PROMPTS.map((key): [string, string] => [`prompts/${lang}/${key}.mp3`, TEXT[lang][key]]));
  const live = CHALLENGES.flatMap((challenge, i) => LANGS.map((lang): [string, string] => [`live/${lang}/${i}.mp3`, challenge[lang]]));
  return [...steps, ...prompts, ...live];
}

async function makeClips(): Promise<void> {
  let made = 0;
  for (const [path, text] of lines()) {
    const file = join(OUT, path);
    if (manifest[path] === text && existsSync(file)) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, await speak(text));
    manifest[path] = text;
    // Saved after every clip, so a failure part way keeps what was made.
    writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    made++;
    console.log(`Made ${path}`);
  }
  console.log(made ? `${made} clips made.` : 'Every clip is up to date.');
}

await (values.list ? listVoices() : makeClips());
