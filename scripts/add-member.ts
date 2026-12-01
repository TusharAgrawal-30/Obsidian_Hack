// Creates an assessor or employer account and prints a one-time password.
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { hashPassword } from '../server/domain/auth.ts';
import { FREE_CREDITS } from '../server/domain/request.ts';
import { store } from '../server/backend.ts';
import { newId } from '../server/store.ts';

const { values } = parseArgs({
  options: {
    org: { type: 'string' },
    kind: { type: 'string', default: 'agency' },
    email: { type: 'string' },
    name: { type: 'string' },
    role: { type: 'string', default: 'Assessor' },
    agency: { type: 'string' },
  },
});

const args = z
  .object({
    org: z.string().trim().min(2).max(100),
    kind: z.enum(['agency', 'employer']),
    email: z.string().trim().toLowerCase().email(),
    name: z.string().trim().min(2).max(80),
    role: z.string().trim().min(2).max(60),
    // Employers name the agency that carries out their requests.
    agency: z.string().trim().min(2).max(100).optional(),
  })
  .refine((a) => a.kind === 'agency' || a.agency, 'Employers need --agency')
  .safeParse(values);

if (!args.success) {
  console.error('Usage: npm run add-member -- --org "Org name" --email a@b.in --name "Full name" [--role Assessor]');
  console.error('   or: npm run add-member -- --kind employer --agency "Agency name" --org "Employer name" --email a@b.in --name "Full name" --role "Site manager"');
  process.exit(1);
}
const { org: orgName, kind, email, name, role, agency: agencyName } = args.data;

if ((await store.find('members', 'email', email)).length) {
  console.error(`${email} already has an account.`);
  process.exit(1);
}

const now = Date.now();
let [org] = await store.find('organisations', 'name', orgName);
if (org && org.kind !== kind) {
  console.error(`"${orgName}" is an ${org.kind}, not an ${kind}.`);
  process.exit(1);
}
if (!org) {
  let agencyId: string | undefined;
  if (kind === 'employer') {
    const [agency] = await store.find('organisations', 'name', agencyName!);
    if (agency?.kind !== 'agency') {
      console.error(`No agency named "${agencyName}". Create an assessor in it first.`);
      process.exit(1);
    }
    agencyId = agency.id;
  }
  org = { id: newId('o'), name: orgName, kind, createdAt: now, ...(agencyId && { agencyId, credits: FREE_CREDITS }) };
  await store.put('organisations', org);
  console.log(`Created ${kind} "${orgName}"${agencyId ? `, sending requests to "${agencyName}" with ${FREE_CREDITS} free credits` : ''}.`);
}

const password = randomBytes(9).toString('base64url');
await store.put('members', { id: newId('m'), orgId: org.id, email, name, role, passwordHash: hashPassword(password), createdAt: now });
console.log(`Account for ${name} <${email}> in "${org.name}".`);
console.log(`Password (shown once): ${password}`);
