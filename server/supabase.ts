import { createWriteStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebStream } from 'node:stream/web';
import { StoreBusy, type Docs, type Store, type Versioned } from './store.ts';

// Plain REST calls to Supabase (PostgREST and Storage) with the service key, server side only.
const BUCKET = 'media';
// PostgREST returns at most this many rows for one request.
export const PAGE_SIZE = 1000;
const WRITE_ATTEMPTS = 8;
const QUERY_TIMEOUT_MS = 20_000;
const TRANSFER_TIMEOUT_MS = 90_000;

export function supabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function base(): string {
  return process.env.SUPABASE_URL!.replace(/\/$/, '');
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return { apikey: key, authorization: `Bearer ${key}`, ...extra };
}

async function ok(res: Response, what: string): Promise<Response> {
  if (!res.ok) throw new Error(`Supabase ${what} returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

function request(path: string, init: RequestInit = {}, timeout = QUERY_TIMEOUT_MS): Promise<Response> {
  return fetch(`${base()}${path}`, { signal: AbortSignal.timeout(timeout), ...init });
}

async function getDoc<T>(kind: string, id: string): Promise<T | null> {
  const res = await ok(await request(`/rest/v1/${kind}?select=doc&id=eq.${encodeURIComponent(id)}`, { headers: headers() }), `get ${kind}`);
  const rows = (await res.json()) as { doc: T }[];
  return rows[0]?.doc ?? null;
}

export const supabaseStore: Store = {
  get: getDoc,
  async put(kind, doc) {
    await ok(
      await request(`/rest/v1/${kind}`, {
        method: 'POST',
        headers: headers({ 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({ id: doc.id, doc }),
      }),
      `put ${kind}`,
    );
  },
  // Writes only if nobody else has written since the read, and starts again from the newer copy otherwise.
  async update(kind, id, change) {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const current = await getDoc<Versioned<Docs[typeof kind]>>(kind, id);
      if (!current) return null;
      const next = { ...change(structuredClone(current)), rev: (current.rev ?? 0) + 1 };
      const params = new URLSearchParams({
        select: 'id',
        id: `eq.${id}`,
        'doc->>rev': current.rev === undefined ? 'is.null' : `eq.${current.rev}`,
      });
      const res = await ok(
        await request(`/rest/v1/${kind}?${params}`, {
          method: 'PATCH',
          headers: headers({ 'content-type': 'application/json', prefer: 'return=representation' }),
          body: JSON.stringify({ doc: next }),
        }),
        `update ${kind}`,
      );
      if (((await res.json()) as unknown[]).length) return next;
      await new Promise((done) => setTimeout(done, Math.random() * 50 * (attempt + 1)));
    }
    throw new StoreBusy(`${kind} ${id} kept changing`);
  },
  async find(kind, field, value, createdAfter) {
    const params = new URLSearchParams({ select: 'doc', [`doc->>${field}`]: `eq.${value}`, order: 'id', limit: String(PAGE_SIZE) });
    // Millisecond timestamps all have 13 digits, so comparing them as text keeps their order.
    if (createdAfter !== undefined) params.append('doc->>createdAt', `gte.${createdAfter}`);
    const found: Docs[typeof kind][] = [];
    for (;;) {
      params.set('offset', String(found.length));
      const res = await ok(await request(`/rest/v1/${kind}?${params}`, { headers: headers() }), `find ${kind}`);
      const rows = (await res.json()) as { doc: Docs[typeof kind] }[];
      found.push(...rows.map((r) => r.doc));
      if (rows.length < PAGE_SIZE) return found;
    }
  },
};

export async function signedUploadUrl(path: string): Promise<string> {
  const res = await ok(
    await request(`/storage/v1/object/upload/sign/${BUCKET}/${path}`, { method: 'POST', headers: headers({ 'x-upsert': 'true' }) }),
    'upload url',
  );
  const { url } = (await res.json()) as { url: string };
  return `${base()}/storage/v1${url}`;
}

export async function download(path: string, dest: string): Promise<boolean> {
  const res = await request(`/storage/v1/object/${BUCKET}/${path}`, { headers: headers() }, TRANSFER_TIMEOUT_MS);
  if (res.status === 400 || res.status === 404) return false;
  await ok(res, 'download');
  await pipeline(Readable.fromWeb(res.body as WebStream), createWriteStream(dest));
  return true;
}

export async function upload(path: string, data: Buffer, contentType: string): Promise<void> {
  await ok(
    await request(
      `/storage/v1/object/${BUCKET}/${path}`,
      { method: 'POST', headers: headers({ 'content-type': contentType, 'x-upsert': 'true' }), body: new Uint8Array(data) },
      TRANSFER_TIMEOUT_MS,
    ),
    'upload',
  );
}

// Uploads every file in dir under prefix, a few at a time.
export async function uploadDir(dir: string, prefix: string, typeOf: (name: string) => string): Promise<void> {
  const names = (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1).replaceAll('\\', '/'));
  for (let i = 0; i < names.length; i += 8) {
    await Promise.all(names.slice(i, i + 8).map(async (n) => upload(`${prefix}/${n}`, await readFile(join(dir, n)), typeOf(n))));
  }
}

export async function signedUrls(paths: string[], expiresIn: number): Promise<string[]> {
  if (paths.length === 0) return [];
  const res = await ok(
    await request(`/storage/v1/object/sign/${BUCKET}`, {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ expiresIn, paths }),
    }),
    'sign urls',
  );
  const rows = (await res.json()) as { signedURL: string | null }[];
  return rows.map((r) => (r.signedURL ? `${base()}/storage/v1${r.signedURL}` : ''));
}

export async function removeObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await ok(
    await request(`/storage/v1/object/${BUCKET}`, {
      method: 'DELETE',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ prefixes: paths }),
    }),
    'remove',
  );
}
