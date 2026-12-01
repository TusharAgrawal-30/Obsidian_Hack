import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './store.ts';

const KEY_FILE = join(DATA_DIR, 'signing-key.pem');

function loadOrCreate(): KeyObject {
  if (existsSync(KEY_FILE)) return createPrivateKey(readFileSync(KEY_FILE));
  mkdirSync(DATA_DIR, { recursive: true });
  const { privateKey } = generateKeyPairSync('ed25519');
  writeFileSync(KEY_FILE, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  return privateKey;
}

export const privateKey = loadOrCreate();
export const publicKey = createPublicKey(privateKey);

// Short form a verifier can compare by eye with the issuer's published key.
export const keyFingerprint = createHash('sha256')
  .update(publicKey.export({ type: 'spki', format: 'der' }))
  .digest('hex')
  .slice(0, 16)
  .replace(/(.{4})(?!$)/g, '$1 ');
