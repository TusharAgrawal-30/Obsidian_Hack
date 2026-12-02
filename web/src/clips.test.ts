import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findClip } from './clips.ts';

const clips = { 'live/en/0.mp3': 'Touch your ear', 'live/hi/0.mp3': 'कान छुएँ', 'prompts/en/step_1.mp3': 'Write the code.' };

for (const [name, lang, text, expected] of [
  ['an instruction', 'en', 'Touch your ear', 'live/en/0.mp3'],
  ['the same in Hindi', 'hi', 'कान छुएँ', 'live/hi/0.mp3'],
  ['a prompt', 'en', 'Write the code.', 'prompts/en/step_1.mp3'],
  ['changed wording', 'en', 'Touch your nose', null],
  ['the wrong language', 'hi', 'Touch your ear', null],
] as const) {
  test(`clip: ${name}`, () => assert.equal(findClip(clips, lang, text), expected));
}
