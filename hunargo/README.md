# HunarGo

**Every job ends in proof, and proof brings the next job.**

HunarGo is a phone-first app for local kaarigars (electricians, plumbers, carpenters, AC and appliance mechanics, painters) and the households that need them. Two loops run on the same trust record:

1. **Walk-in job (daily).** The worker finishes any job, found anywhere: the naka, WhatsApp, a regular customer. They tap **Naya kaam**, pick the work and the amount, and show a QR. The customer scans it on their own phone (no app, no account), confirms, says whether they paid, and rates. A **Kaam Receipt** is signed.
2. **Booked job (growth).** A customer photographs the problem. Gemini picks the issue from a fixed catalog with a fair price band. Nearby verified workers are pinged in **fair random waves**, and the first to accept gets the address. A start code at the door, an "after" photo, the same co-sign step, and a signed receipt with a 30-day fix guarantee.

What builds up from those receipts:

- **Khata** (`/k/:id`): the worker's public, portable work record (verified jobs, share witnessed on site, rating, areas, kinds of work).
- **Kamai Report** (`/m/:id`): a signed 3, 6 or 12-month income summary for a lender or landlord. It expires in 30 days.
- **Payer score:** workers rate customers too. Customers who leave workers unpaid are flagged on the next ping.

Zero commission: payment goes straight to the worker by UPI or cash. HunarGo never holds money.

**Setu (सेतु), the bridge to HunarPass.** HunarPass proves a skill once, and HunarGo keeps proving it:

- On jobs covered by a HunarPass test, the worker photographs each test step before closing up (an **X-ray receipt**), and Gemini pre-marks each photo the way a HunarPass assessor would.
- Those receipts keep a linked HunarPass card **live**, fade it, or send it **under review**, using HunarPass's own job-report format.
- Risky electrical jobs go only to live card holders.
- A worker without a card earns a signed **referral to the test** after 3 clean X-ray jobs.

See [docs/SETU.md](docs/SETU.md).

The idea scorecard and full plan are in [docs/PLAN.md](docs/PLAN.md).

## Why it is built this way

| How others failed | What HunarGo does |
|---|---|
| Leakage: after one job the customer calls the worker directly | Going direct is fine. The worker still logs the job to grow their record. |
| A household needs repairs only 3–4 times a year | The worker uses the app daily for their own jobs, not only bookings |
| 20–30% commission angered workers | Zero commission. UPI goes straight to the worker. |
| Unverified leads sold to five workers | One job, pinged to 3 workers per wave. First accept wins, atomically. |
| Reviews and reputation locked inside one app | The Khata is a public link the worker owns and can show anywhere |
| Workers cannot prove their income | The Kamai Report is signed, expires, and can be checked by scanning its QR |

## Run it

Needs Node 24.

```powershell
npm install
npm run seed
npm run build
npm start
```

Open http://localhost:8790. The port is **8790**, not 8787, so it can run next to HunarPass.

To connect the real HunarPass, set `HUNARPASS_URL=http://localhost:8787` in `.env`. Real cards are then checked against that server's signing key. Seeded alone, the cards come from a local demo issuer. From the repo root, `npm run hunar:setup` and `npm run hunar` run both apps together with real HunarPass cards: see [../docs/HUNAR.md](../docs/HUNAR.md).

To turn on the AI (photo diagnosis and X-ray marks), put a free Gemini key from [Google AI Studio](https://aistudio.google.com/apikey) in `.env` as `GEMINI_API_KEY=...`. `GEMINI_MODEL` defaults to `gemini-2.5-flash`. Without a key, customers pick the problem from the catalog, X-ray photos are kept unmarked, and everything else works the same.

For development: `npm run dev` (server with reload) and `npm run dev:web` (Vite on port 5173, proxying `/api`).

### Demo logins (from `npm run seed`)

| Who | Phone | PIN |
|---|---|---|
| Ramesh Kumar (electrician + AC, verified, 112 jobs) | 9800000001 | 1234 |
| Salim Shaikh (plumber, verified) | 9800000002 | 1234 |
| Suresh (plumber, HunarPass card under review: 3 jobs came back) | 9800000003 | 1234 |
| Anita (electrician, HunarPass card fading: no field proof) | 9800000004 | 1234 |
| Mohan Shinde (electrician, no card, 2 of 3 clean X-ray jobs) | 9800000008 | 1234 |
| Other workers | 9800000005 – 9800000010 | 1234 |
| Priya Deshmukh (customer) | 9900000001 | none |
| Sai Builders (customer who doesn't pay) | 9900000004 | none |

The full list is written to `.data/demo-logins.txt`.

### Checks

```powershell
npm run typecheck
npm test
npm run demo-run
```

`demo-run` drives both loops through the API against the running server: a walk-in receipt, the worker refused on their own job, a ping, a double accept (409), a wrong start code (400), a booked receipt, a guarantee callback, and a 6-month Kamai Report.

Tamper check: `npm run tamper -- <receiptId>` (or no id for the newest) multiplies a stored receipt's amount by 10 without re-signing it. Its page then says **Changed after signing**. Run `npm run seed` again afterwards.

## Demo story (4 minutes)

Use three browser windows, and a private window for the customer, because one browser cannot be both the worker and the customer who confirms. Keep `/ops` on the projector.

1. **Walk-in:** Ramesh (`/w`) taps **Naya kaam**, chooses "Ceiling fan" and ₹250, and shows the QR. The customer window opens the link, confirms "paid by UPI", and gives 5 stars. Ramesh's screen flips to **Receipt ready**, and his Khata ticks up.
2. **Booking:** Priya (`/book`) picks "Tap leaking" or uploads a photo, enters her address, and taps **Find a kaarigar**. The radar shows "2 pinged within 2 km", and `/ops` draws the ping lines. Salim's phone reads the job aloud in Hindi.
3. Salim accepts and sees Priya's payer score. Priya sees "✓ Skill test passed · N verified jobs near you" and the start code. Salim enters the code, takes the after photo, enters the amount and taps finish. Priya confirms.
4. **Kamai Report:** Ramesh taps **6 months**. The signed page shows his confirmed earnings by month, with a QR to verify.
5. **Setu:**
   1. Arjun books "Sparking or burnt wire". Only live HunarPass card holders are pinged, and Anita's fading card keeps her out.
   2. Ramesh accepts and arrives. **Work done** stays locked until the four X-ray step photos are in. Arjun sees them before confirming, and the receipt signs them.
   3. Open `/p/c_demo00ramesh` (live), `/p/c_demo02suresh` (under review) and `/p/c_demo03anita` (fading).
   4. Mohan does one more switch or light walk-in with the X-ray photos. His Setu panel then offers **Get referral to the test**.
6. **Tamper:** run `npm run tamper -- <id>` and reload the receipt. It shows **Changed after signing — do not trust**.

## Real phones

Camera, location and voice need HTTPS on phones. Laptop `localhost` windows already work. For phones, run a quick tunnel (install `cloudflared` first):

```powershell
cloudflared tunnel --url http://localhost:8790
```

Then open the `https://…trycloudflare.com` address on each phone. QR codes use the address the page was opened from. Set `PUBLIC_BASE_URL` to override it.

**Location:** the pilot runs in one neighbourhood (Kothrud, Pune). If a device is more than 25 km away or has no location, it uses the demo point. Add `?demo=lat,lng` to a URL to force a position.

## How it works

- **Stack:** Node 24 running TypeScript directly, Express 5, React 19 with Vite, Zod, and `qrcode`. Data is stored as a JSON file in `.data/`; photos go in `.data/media/`.
- **Signing:** receipts and Kamai Reports are Ed25519-signed over canonical JSON. `/api/keys` publishes the public key, and every receipt page shows the key fingerprint.
- **Dispatch** (`server/domain/dispatch.ts`, pure, with an injected RNG):
  - Weight = `exp(-km/2) × (verified ? 1.5 : 1) × bayesRating/5 × 1/(1+jobsToday) × (1 + 0.1 × jobsNearby)`.
  - Each wave picks 3 workers without replacement, lasts 30 s, and widens the radius 2 → 4 → 8 km. After that the job ends as "no kaarigar".
  - Waves advance on each poll, so there are no timers.
- **Witness:** a receipt is "on site" if the start code was checked at the door, or if the customer's phone was within 300 m of the worker's. Otherwise it is "confirmed". The server refuses a confirmation from the worker's login, the worker's device cookie, or the worker's phone number.
- **Ratings:** Bayesian, with a prior of 4 stars weighted as 3 ratings.
- **Diagnosis:** Gemini (`gemini-2.5-flash` by default, free tier) with a JSON response schema. The issue id is an enum of catalog ids, so the model can't invent a job or a price. Prices only ever come from `catalog/issues.json`. Any error, timeout or missing key falls back to the picker.

## Known limits (say them out loud)

- A worker with a second phone and a second number could confirm their own walk-in. The receipt records the witness type and distance, and a later version would weight unknown customers lower.
- Payment is self-reported. There is no payment gateway or SMS one-time code.
- The AI diagnosis is advice. The customer can always change it.
- With fewer than about 5 online workers within 4 km, bookings end as "no kaarigar". That is why the launch is one neighbourhood at a time, and why walk-in receipts are useful before any bookings exist.
- Data lives on one machine. There is no hosted database yet.
- Setu: the card name match uses the first name only, the HunarPass issuer is a local demo unless `HUNARPASS_URL` is set, the X-ray AI marks are advice, and seeded X-ray receipts have no photo files. See [docs/SETU.md](docs/SETU.md).
- Updates come from polling every 2 s. There are no push notifications, so the worker's page must be open to hear pings.
