import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identityStatement, videoStatement } from './card-text.ts';
import { TEXT } from './i18n.ts';

const identity: [string, Parameters<typeof identityStatement>[0], RegExp][] = [
  ['older card', { source: 'camera' }, /without a recorded identity check/],
  ['ID checked', { source: 'camera', face: 'witness_confirmed', idSeen: 'voter_id' }, /checked the worker's photo ID/],
  ['no ID', { source: 'camera', face: 'witness_confirmed', idSeen: 'none' }, /No photo ID was recorded/],
];

for (const [name, facts, expected] of identity) {
  test(`identity statement: ${name}`, () => assert.match(TEXT.en[identityStatement(facts)], expected));
}

const video: [string, Parameters<typeof videoStatement>[0], string][] = [
  ['proven live', { source: 'camera', live: 'live' }, 'Recorded live in the app'],
  ['not proven', { source: 'camera', live: 'not_live' }, 'Recorded in the app, not shown to be live'],
  ['uploaded', { source: 'file', live: 'file' }, 'Uploaded file, not recorded live'],
  ['older camera card', { source: 'camera' }, 'Recorded in the app'],
  ['older file card', { source: 'file' }, 'Uploaded file, not recorded live'],
];

for (const [name, facts, expected] of video) {
  test(`video statement: ${name}`, () => assert.equal(TEXT.en[videoStatement(facts)], expected));
}
