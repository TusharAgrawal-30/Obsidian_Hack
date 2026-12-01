// Drives both loops through the API, as separate people on separate phones, and checks the receipts.
// Needs a running server on freshly seeded data:  npm run seed && npm start,  then  npm run demo-run
const BASE = process.argv[2] ?? 'http://localhost:8790';

// One cookie jar per person, like separate phones.
class Phone {
  cookies = new Map<string, string>();
  who: string;
  constructor(who: string) {
    this.who = who;
  }

  async call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const eq = pair!.indexOf('=');
      this.cookies.set(pair!.slice(0, eq), pair!.slice(eq + 1));
    }
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }

  async ok<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
    const { status, data } = await this.call<T>(method, path, body);
    if (status >= 300) throw new Error(`${this.who}: ${method} ${path} -> ${status} ${JSON.stringify(data)}`);
    return data;
  }
}

const CENTER = { lat: 18.5074, lng: 73.8077 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (s: string) => console.log(`  ✓ ${s}`);

async function walkIn() {
  console.log('Walk-in job');
  const ramesh = new Phone('Ramesh');
  await ramesh.ok('POST', '/api/worker/login', { phone: '9800000001', pin: '1234' });
  const { id } = await ramesh.ok<{ id: string }>('POST', '/api/worker/walkin', { issueId: 'fan_repair', amount: 250, at: CENTER });
  say(`Ramesh opened job ${id} and shows its QR`);

  const self = await ramesh.call('POST', `/api/jobs/${id}/confirm`, { name: 'Ramesh', phone: '9811111111', paid: 'now', method: 'upi', stars: 5 });
  if (self.status !== 403) throw new Error(`worker confirming own job should be refused, got ${self.status}`);
  say('Ramesh cannot confirm his own job');

  const kavita = new Phone('Kavita');
  await kavita.ok('GET', `/api/jobs/${id}`);
  const { receiptId } = await kavita.ok<{ receiptId: string }>('POST', `/api/jobs/${id}/confirm`, {
    name: 'Kavita Joshi',
    phone: '9900000003',
    paid: 'now',
    method: 'upi',
    stars: 5,
    at: { lat: CENTER.lat + 0.0002, lng: CENTER.lng },
  });
  const rec = await kavita.ok<{ status: string; payload: { witness: string; amount: number } }>('GET', `/api/receipts/${receiptId}`);
  if (rec.status !== 'valid' || rec.payload.witness !== 'on_site') throw new Error(`receipt ${JSON.stringify(rec)}`);
  say(`Kavita confirmed on her phone: receipt ${receiptId} is valid, witnessed on site, ₹${rec.payload.amount}`);
  await ramesh.ok('POST', `/api/receipts/${receiptId}/worker-says`, { says: 'good' });
  say('Ramesh rated Kavita as a customer');
  return { ramesh, receiptId };
}

async function booking() {
  console.log('Booked job');
  const priya = new Phone('Priya');
  await priya.ok('POST', '/api/customer/session', { name: 'Priya Deshmukh', phone: '9900000001' });
  const { id } = await priya.ok<{ id: string }>('POST', '/api/bookings', {
    issueId: 'tap_leak',
    note: 'Kitchen tap dripping all night',
    at: CENTER,
    address: 'Flat 4, Shanti Apartments, Kothrud',
    diagnosis: null,
  });
  say(`Priya booked ${id}`);

  // Every plumber's phone is open and polling.
  const plumbers = await Promise.all(
    ['9800000002', '9800000003', '9800000007'].map(async (phone) => {
      const p = new Phone(phone);
      await p.ok('POST', '/api/worker/login', { phone, pin: '1234' });
      return p;
    }),
  );
  let winner: Phone | null = null;
  for (let tries = 0; tries < 20 && !winner; tries++) {
    for (const p of plumbers) {
      const home = await p.ok<{ pings: { id: string; address: string | null; payer: unknown }[] }>('GET', '/api/worker/home');
      const ping = home.pings.find((x) => x.id === id);
      if (ping) {
        if (ping.address !== null) throw new Error('address shown before accepting');
        winner = p;
        break;
      }
    }
    if (!winner) await sleep(500);
  }
  if (!winner) throw new Error('no plumber was pinged');
  say(`Plumber ${winner.who} was pinged (address hidden until accepted)`);

  const accepted = await winner.ok<{ address: string }>('POST', `/api/jobs/${id}/accept`);
  if (!accepted.address) throw new Error('address missing after accept');
  const loser = plumbers.find((p) => p !== winner)!;
  const second = await loser.call('POST', `/api/jobs/${id}/accept`);
  if (second.status < 400) throw new Error('a second worker could accept the same job');
  say(`${winner.who} accepted; a second accept is refused (${second.status})`);

  const view = await priya.ok<{ code: string; worker: { name: string } }>('GET', `/api/jobs/${id}`);
  say(`Priya sees ${view.worker.name} coming and the start code ${view.code}`);
  const wrong = await winner.call('POST', `/api/jobs/${id}/arrive`, { code: view.code === '0000' ? '1111' : '0000' });
  if (wrong.status !== 400) throw new Error('wrong start code accepted');
  await winner.ok('POST', `/api/jobs/${id}/arrive`, { code: view.code, at: CENTER });
  say('Start code checked at the door');
  await winner.ok('POST', `/api/jobs/${id}/finish`, { amount: 300, at: CENTER });
  const { receiptId } = await priya.ok<{ receiptId: string }>('POST', `/api/jobs/${id}/confirm`, { paid: 'now', method: 'upi', stars: 5, at: CENTER });
  const rec = await priya.ok<{ status: string; guaranteeOpen: boolean }>('GET', `/api/receipts/${receiptId}`);
  if (rec.status !== 'valid' || !rec.guaranteeOpen) throw new Error(`receipt ${JSON.stringify(rec)}`);
  say(`Receipt ${receiptId} is valid with a 30-day fix guarantee`);
  const { id: callback } = await priya.ok<{ id: string }>('POST', `/api/receipts/${receiptId}/callback`);
  say(`"Problem came back" opened free callback ${callback}`);
  await priya.ok('POST', `/api/jobs/${callback}/cancel`);
}

async function kamai(ramesh: Phone) {
  console.log('Income report');
  const { path } = await ramesh.ok<{ path: string }>('POST', '/api/worker/kamai', { months: 6 });
  const rep = await new Phone('Bank').ok<{ status: string; payload: { jobs: number; total: number } }>('GET', `/api/kamai/${path.split('/').pop()}`);
  if (rep.status !== 'valid') throw new Error('report signature invalid');
  say(`Signed 6-month report: ${rep.payload.jobs} jobs, ₹${rep.payload.total.toLocaleString('en-IN')}`);
}

try {
  const { ramesh, receiptId } = await walkIn();
  await booking();
  await kamai(ramesh);
  console.log(`\nAll checks passed. Try: npm run tamper -- ${receiptId}`);
} catch (err) {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
