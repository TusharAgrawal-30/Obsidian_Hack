import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './store.ts';

// Hosted servers take secrets from the environment; a local run keeps them in .data.
function localSecret(file: string, create: () => string): string {
  const path = join(DATA_DIR, file);
  if (existsSync(path)) return readFileSync(path, 'utf8');
  mkdirSync(DATA_DIR, { recursive: true });
  const value = create();
  writeFileSync(path, value, { mode: 0o600 });
  return value;
}

function signingKey(): KeyObject {
  const pem = process.env.SIGNING_KEY_PEM?.replaceAll('\\n', '\n');
  if (pem) return createPrivateKey(pem);
  return createPrivateKey(
    localSecret('signing-key.pem', () =>
      generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    ),
  );
}

export const keyFromEnv = Boolean(process.env.SIGNING_KEY_PEM);
export const privateKey = signingKey();
export const publicKey = createPublicKey(privateKey);
export const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

// Short form a verifier can compare by eye with the issuer's published key.
export const keyFingerprint = createHash('sha256')
  .update(publicKey.export({ type: 'spki', format: 'der' }))
  .digest('hex')
  .slice(0, 16)
  .replace(/(.{4})(?!$)/g, '$1 ');

export const authSecret = process.env.AUTH_SECRET ?? localSecret('auth-secret', () => randomBytes(32).toString('base64url'));
