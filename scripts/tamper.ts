// Demo: change one field of a stored card without re-signing it, then open the card page.
import { hosted, store } from '../server/backend.ts';

const args = process.argv.slice(2);
const live = args.includes('--live');
const [id, newName = 'Someone E'] = args.filter((a) => a !== '--live');
if (!id) {
  console.error('Usage: npm run tamper -- <credentialId> [new display name] [--live]');
  process.exit(1);
}
if (hosted && !live) {
  console.error('This would damage a card in the live database. Add --live to do it on purpose.');
  process.exit(1);
}

const card = await store.get('credentials', id);
if (!card?.payload) {
  console.error(card ? `Card ${id} was deleted by the worker` : `No card ${id}`);
  process.exit(1);
}

console.log(`Worker on card: "${card.payload.worker}" -> "${newName}"`);
await store.put('credentials', { ...card, payload: { ...card.payload, worker: newName } });
console.log(`Signature left unchanged. Open /c/${id} to see the result.`);
