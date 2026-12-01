import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_SIZE, supabaseStore } from './supabase.ts';
import type { Organisation, Versioned } from './store.ts';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const org: Organisation = { id: 'o_1', name: 'Agency', kind: 'agency', createdAt: 1 };

test('an update that loses a race is applied again to the newer copy', async () => {
  let stored: Versioned<Organisation> = { ...org };
  let writes = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method !== 'PATCH') return Response.json([{ doc: stored }]);
    // Another server writes between the first read and the first write.
    if (writes++ === 0) stored = { ...stored, name: 'Renamed elsewhere', rev: 1 };
    const expected = stored.rev === undefined ? 'is.null' : `eq.${stored.rev}`;
    if (url.searchParams.get('doc->>rev') !== expected) return Response.json([]);
    stored = (JSON.parse(String(init.body)) as { doc: Organisation }).doc;
    return Response.json([{ id: stored.id }]);
  };
  const result = await supabaseStore.update('organisations', 'o_1', (o) => ({ ...o, faceSearch: true }));
  assert.equal(writes, 2);
  assert.deepEqual(stored, { ...org, name: 'Renamed elsewhere', faceSearch: true, rev: 2 });
  assert.deepEqual(result, stored);
});

test('updating a missing document writes nothing', async () => {
  globalThis.fetch = async (_input, init) => {
    assert.notEqual(init?.method, 'PATCH');
    return Response.json([]);
  };
  assert.equal(await supabaseStore.update('organisations', 'o_none', (o) => o), null);
});

test('searches read every page', async () => {
  const rows = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => ({ doc: { ...org, id: `o_${i}` } }));
  globalThis.fetch = async (input) => {
    const offset = Number(new URL(String(input)).searchParams.get('offset'));
    return Response.json(rows.slice(offset, offset + PAGE_SIZE));
  };
  assert.equal((await supabaseStore.find('organisations', 'name', 'Agency')).length, PAGE_SIZE + 3);
});
