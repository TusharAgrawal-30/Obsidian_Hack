// Creates an assessor or employer account and prints a one-time password.
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { hashPassword } from '../server/domain/auth.ts';
import { store } from '../server/backend.ts';
import { newId } from '../server/store.ts';

const { values } = parseArgs({
  options: {
    org: { type: 'string' },
    kind: { type: 'string', default: 'agency' },
    email: { type: 'string' },
    name: { type: 'string' },
    role: { type: 'string', default: 'Assessor' },
  },
});

const args = z
  .object({
    org: z.string().trim().min(2).max(100),
    kind: z.enum(['agency', 'employer']),
    email: z.string().trim().toLowerCase().email(),
    name: z.string().trim().min(2).max(80),
    role: z.string().trim().min(2).max(60),
  })
  .safeParse(values);

if (!args.success) {
  console.error('Usage: npm run add-member -- --org "Org name" --email a@b.in --name "Full name" [--role Assessor] [--kind agency|employer]');
  process.exit(1);
}
const { org: orgName, kind, email, name, role } = args.data;

if ((await store.find('members', 'email', email)).length) {
  console.error(`${email} already has an account.`);
  process.exit(1);
}

const now = Date.now();
let [org] = await store.find('organisations', 'name', orgName);
if (!org) {
  org = { id: newId('o'), name: orgName, kind, createdAt: now };
  await store.put('organisations', org);
  console.log(`Created ${kind} "${orgName}".`);
}

const password = randomBytes(9).toString('base64url');
await store.put('members', { id: newId('m'), orgId: org.id, email, name, role, passwordHash: hashPassword(password), createdAt: now });
console.log(`Account for ${name} <${email}> in "${org.name}".`);
console.log(`Password (shown once): ${password}`);
