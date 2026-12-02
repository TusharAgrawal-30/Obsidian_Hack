// Changes the amount on a stored receipt without re-signing it, to show that the receipt page notices.
// npm run tamper -- <receipt id>      (no id: the newest receipt)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, type StoredReceipt } from '../server/store.ts';

const file = join(DATA_DIR, 'db.json');
const db = JSON.parse(readFileSync(file, 'utf8')) as { receipts: Record<string, StoredReceipt> };
const wanted = process.argv[2];
const target = wanted ? db.receipts[wanted] : Object.values(db.receipts).sort((a, b) => b.createdAt - a.createdAt)[0];
if (!target) {
  console.error(wanted ? `No receipt ${wanted}` : 'No receipts yet');
  process.exit(1);
}
const before = target.payload.amount;
target.payload.amount = before * 10;
writeFileSync(file, JSON.stringify(db, null, 2));
console.log(`Receipt ${target.id}: amount changed from ₹${before} to ₹${target.payload.amount}, signature left as it was.`);
console.log(`Open /r/${target.id} — it should now say the receipt was changed after signing.`);
