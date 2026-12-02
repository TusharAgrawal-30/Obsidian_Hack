// Serves the built web app's hashed bundles compressed and cached for good.
//
// Vite names every bundle by its content hash, so a file under /assets never changes: browsers may keep it
// forever. Text files are compressed once (brotli, else gzip) and held in memory. This matters most over the
// free tunnels used for phone demos, which can be slow.
import type { NextFunction, Request, Response } from 'express';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const TEXT = new Set(['.js', '.css', '.svg', '.json', '.txt', '.html', '.map']);
const NAME = /^[\w.-]+$/;

export function assets(dist: string) {
  const cache = new Map<string, Promise<{ br: Buffer; gzip: Buffer } | null>>();
  const packed = (name: string) => {
    let hit = cache.get(name);
    if (!hit) {
      hit = readFile(join(dist, 'assets', name)).then(
        (raw) => ({
          br: brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
          gzip: gzipSync(raw, { level: 9 }),
        }),
        () => null,
      );
      cache.set(name, hit);
    }
    return hit;
  };

  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = /^\/assets\/([^/]+)$/.exec(req.path);
    if (!m) return next();
    const name = m[1]!;
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    const accept = String(req.headers['accept-encoding'] ?? '');
    const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
    // Anything else (images, fonts, old clients) goes to express.static, still with the cache header.
    if (!NAME.test(name) || !TEXT.has(extname(name)) || !encoding) return next();
    const body = await packed(name);
    if (!body) return next();
    res.type(extname(name));
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.end(req.method === 'HEAD' ? undefined : body[encoding]);
  };
}
