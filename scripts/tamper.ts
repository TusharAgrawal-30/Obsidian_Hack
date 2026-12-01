// Demo: change one field of a stored card without re-signing it, then open the card page.
import { load, save } from '../server/store.ts';

const [id, newName = 'Someone E'] = process.argv.slice(2);
if (!id) {
  console.error('Usage: npm run tamper -- <credentialId> [new display name]');
  process.exit(1);
}

const db = load();
const card = db.credentials[id];
if (!card) {
  console.error(`No card ${id}`);
  process.exit(1);
}

console.log(`Worker on card: "${card.payload.worker}" -> "${newName}"`);
card.payload.worker = newName;
save(db);
console.log(`Signature left unchanged. Open /c/${id} to see the result.`);
