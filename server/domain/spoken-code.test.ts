import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeSpoken, type Word } from './spoken-code.ts';

const words = (texts: string[], start = 1): Word[] =>
  texts.map((text, i) => ({ text, start: start + i * 0.4 }));

const cases: [string, Word[], boolean][] = [
  ['digits as one token', words(['My', 'code', 'is', '4721.']), true],
  ['digits spaced out', words(['4', '7', '2', '1']), true],
  ['English words', words(['four', 'seven', 'two', 'one']), true],
  ['Hindi words', words(['चार', 'सात', 'दो', 'एक']), true],
  ['Kannada words', words(['ನಾಲ್ಕು', 'ಏಳು', 'ಎರಡು', 'ಒಂದು']), true],
  ['Devanagari numerals', words(['४७२१']), true],
  ['Kannada numerals', words(['೪೭೨೧']), true],
  ['digits with commas', words(['4,', '7,', '2,', '1']), true],
  ['wrong code', words(['4', '7', '2', '2']), false],
  ['digits split by a word', words(['4', '7', 'and', '2', '1']), false],
  ['said too late', words(['4721'], 20), false],
  ['empty transcript', [], false],
];

for (const [name, w, expected] of cases) {
  test(`spoken code: ${name}`, () => assert.equal(codeSpoken(w, '4721'), expected));
}
