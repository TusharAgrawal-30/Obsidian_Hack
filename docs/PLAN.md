# HunarGo: every job ends in proof, and proof brings the next job (hackathon build plan)

## Context

HunarPass proves one skill on one day. You asked for something new for daily workers and households, rated against other ideas, and picked on its score. It starts fresh in a new repo or branch, reusing HunarPass's proven parts: signing, anti-cheat, auth, Hindi voice and the store. The demo is **under 24 hours away**.

The old business plan stays in `hunarpass/docs/MASTER_PLAN.md`. The HunarPass folder has someone's uncommitted changes; **do not touch it**.

---

## 1. Idea scorecard

**Why earlier attempts failed:**
- **Leakage:** after the first job the customer saves the worker's number and the app is bypassed. This killed Housejoy, Taskbob and Timesaverz.
- **Low frequency:** a household needs a repair 3–4 times a year.
- **Commission anger:** Urban Company's 20–30% cut led to worker strikes.
- **No trust:** JustDial sells the same unverified lead to five workers.
- **Worthless certificates:** PMKVY certificates were issued in bulk and employers stopped trusting them.
- **Reputation locked to one app.**
- **Workers can't prove their income.**

**Weights:** on-ground usefulness 30%, novelty 25%, buildable in 24 hours 20%, demo impact 15%, business viability 10%. Scores are out of 10.

| # | Idea | Useful | Novel | 24h | Demo | Biz | **Score** | Fatal flaw |
|---|---|---|---|---|---|---|---|---|
| A | **HunarGo v1**: Rapido for repairs (AI diagnosis, fair random pings, start code, receipt) | 8 | 5 | 6 | 9 | 5 | **6.7** | The core idea already exists (Urban Company), and leakage plus low frequency kill retention |
| B | **Kaam Khata**: every real job is co-signed by the customer as a receipt, building a portable work history, a payer score for contractors and income proof | 8 | 9 | 8 | 6 | 6 | **7.6** | No way to find new work, so workers have little reason to start |
| C | **Ustaad-Shagird**: masters vouch for apprentices and stake their own reputation | 6 | 9 | 7 | 5 | 4 | 6.6 | Slow feedback loop and a hard demo |
| D | **Digital Naka**: the 7 AM labour market on the phone | 9 | 5 | 7 | 6 | 4 | 6.7 | Contractors already have their naka and phone networks |
| E | **Fix-it-or-call**: AI says "fix it yourself" or "call a pro" | 6 | 5 | 8 | 7 | 4 | 6.1 | Thin; a chatbot can already do this |
| F | **Bharosa Bell**: the society gate guard scans the worker's QR, and the resident confirms the work | 7 | 5 | 7 | 6 | 7 | 6.4 | MyGate and NoBrokerHood already do gate entry |
| **G** | **A + B fused: "Khata-first, ping-second"** | 9 | 9 | 6 | 9 | 7 | **8.1** | Biggest scope; handled by the cut list in §5 |

**Winner: G.** It answers each flaw:
- Every job ends in a receipt co-signed on the customer's own phone, whether the job came from a booking, the naka, WhatsApp or a regular customer.
- Leakage stops hurting. Going direct is welcome, because the worker still logs the job to grow their record.
- Low frequency stops mattering. The worker uses the app every day for their own jobs, not only when a booking happens.
- Nearby pings are then dispatched using that trust data, such as "6 verified jobs on your street".
- Payment goes straight to the worker by UPI, with zero commission.
- Workers rate customers too. Non-payers sink in the ping order, and unpaid receipts become reminders.
- The signed income summary (Kamai Report) gives workers something they've never had: proof of earnings for a loan or a rented room.

---

## 2. The product (G)

### Two daily loops
1. **Walk-in job: the core, used daily.** The worker taps "Naya kaam" (new job) and picks the work type from the catalog. They agree the amount and show a QR code. The customer scans it on their own phone, with no app or login, and sees the worker's photo, badge and amount. The customer confirms and says whether it is paid. Both sides rate each other, and a **Kaam Receipt** is signed.
2. **Booked job: the growth loop, Rapido-style.**
   1. The customer photographs the problem. Claude picks the issue from the catalog and shows the trade, likely part and fair price band.
   2. **Fair random pings** go to 3 nearby workers.
   3. The first to accept gets the job and the exact address.
   4. A 4-digit start code is given on arrival, and the worker takes an "after" photo at the end.
   5. The same co-sign step as the walk-in job produces the receipt.

### What builds up
- **Khata page** (`/k/:id`, public): verified jobs by type, areas worked, ratings, years active and the HunarPass skill badge. The worker owns it and it moves with them.
- **Payer score:** customers or contractors who mark "not paid" or dispute often get flagged. Workers see this before they accept a ping.
- **Kamai Report:** a signed summary of 3 or 6 months of confirmed earnings, shared by an expiring link (for lenders and landlords).
- **30-day fix guarantee** on booked jobs: "Problem came back" creates a free callback, offered first to the same worker.

### Built for a worker's real day
- Hindi first. Each ping is read aloud with `speechSynthesis` (`hi-IN`) and the phone vibrates.
- Big buttons and a "Free now / Busy" toggle.
- An "Earned today ₹…" total.
- Phone number and PIN login, with no email, fee or kit.
- The address is shown only after the worker accepts.
- The worker's family contact gets a live "on a job at…" link (Could).

### Dispatch (`domain/dispatch.ts`, pure with an injected RNG)
- **Candidates:** online workers with the matching trade, not on a job, not already pinged, within the radius.
- **Weight:** `exp(-km/2) × (verified ? 1.5 : 1) × bayesRating/5 × 1/(1+jobsToday) × (1 + 0.1 × verifiedJobsNearby)`.
- **Waves:** draw 3 without replacement. Each wave lasts 30 s, and the radius goes 2 → 4 → 8 km. After that the job ends as `no_kaarigar`.
- **Accepting:** the server advances waves on each poll, so no timers are needed. The first accept wins through `store.update`, which re-checks that the status is still `pinging`.
- **Customer side:** customers with a low payer score are shown to workers with a warning.

### Diagnose (`server/diagnose.ts`)
- **Call:** `@anthropic-ai/sdk` with model `claude-opus-5-5`.
  - `output_config.effort: "low"`.
  - `output_config.format` JSON schema where `issueId` is an **enum of catalog ids**, plus `confidence`, `noteEn`, `noteHi` and `safety`.
  - Refusal `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`).
- **Image:** one photo, shrunk to 1024 px on the client and sent as base64 JPEG. The system prompt and catalog are cached.
- **Checks:** read `stop_reason` before parsing.
- **Fallback:** with no API key or after a 15 s timeout, a catalog picker appears.
- **Prices** come only from the catalog.

### Payments
- Show a `upi://pay?...` link and its QR. HunarGo never holds money.
- Payment is self-reported: UPI, cash or not yet.
- A "not yet" leaves the receipt marked unpaid, and the worker can send a reminder link.

### Business model (one slide; not built)
| Who | What they pay |
|---|---|
| Customers | ₹19 to book a **new** kaarigar; repeat and walk-in jobs are free |
| Housing societies | ₹999 a month for a verified roster with priority pings |
| Lenders | A fee per Kamai Report check, with the worker's consent |
| Workers | Always free, with zero commission |

The launch plan is one neighbourhood at a time, with a kirana shop booking on behalf of residents without smartphones.

---

## 3. Demo story (4 minutes, three windows or phones plus Ops)

1. **Walk-in:** Ramesh finishes a fan repair. He shows his QR, the customer scans it and confirms "₹250 paid by UPI", and a receipt appears. Ramesh's Khata ticks up.
2. **Booking:** Priya photographs a dripping tap. The AI says *Plumber · tap cartridge · ₹200–350*. The radar pings 3 people. Ramesh's phone speaks the job aloud in Hindi; Salim's ping times out.
3. Ramesh accepts and sees Priya's payer score. Priya sees "6 verified jobs on your street · Skill test passed". Then the start code, the "after" photo, Priya's confirmation and both ratings.
4. **Kamai Report:** Ramesh shares a signed 6-month earnings summary of ₹38,400 over 112 jobs, for a loan.
5. **Tamper check:** edit a stored receipt's amount, and the page shows "changed after signing".

---

## 4. Build: fresh repo, same proven stack

- **Location:** new folder `D:\Obsidian_hacks\hunargo` with `git init`. You add the remote and push to your new branch.
- **Stack:** Node 24, Express 5, React 19, Vite, Zod and `qrcode`, with the local JSON store. Polling every 2 s; no websockets or Supabase within the 24 hours.

**Copied from HunarPass and adapted:**

| From `hunarpass/` | Use |
|---|---|
| `server/domain/credential.ts` (canonical, signPayload, signatureValid, displayName, cardStatus) | Receipts and Kamai Reports |
| `server/keys.ts` | Ed25519 key in `.data/` |
| `server/domain/auth.ts` | Worker phone+PIN (scrypt), HMAC cookie tokens, attempt limits |
| `server/store.ts` (Store, `update` with rev, localStore, newId) | Store with new kinds: workers, customers, jobs, receipts |
| `server/domain/session.ts` `newCode()`, `server/domain/request.ts` `mobileNumber()` | Start code, phone check |
| `server/headers.ts`, `app.ts`, `main.ts` | Server shell and CSP. Add the OpenStreetMap tile host to `img-src`. |
| `server/domain/feedback.ts` (reportProblem, poorStreak) | Base for the payer score and poor-streak flags |
| `web/src/styles.css`, `nav.ts`, `Problem.tsx`, `i18n.ts` pattern, `LangSwitch.tsx` | UI base and the English/Hindi switch |
| `server/domain/fingerprint.ts` | Reuse check on "after" photos (Could) |

### File layout
```
hunargo/
  catalog/issues.json            # ~20 issues, 5 trades: id, trade, en/hi, price band, parts
  server/domain/
    geo.ts dispatch.ts job.ts rating.ts receipt.ts kamai.ts payer.ts  (+ *.test.ts each)
  server/diagnose.ts routes.ts store.ts keys.ts auth.ts headers.ts app.ts main.ts
  web/src/pages/
    Home.tsx        # "Mujhe kaarigar chahiye" / "Main kaarigar hoon"
    Book.tsx        # photo → AI card → location → radar → matched → confirm/rate
    Worker.tsx      # login, Free toggle, ping card (countdown, voice, vibrate), job flow, Naya kaam QR, earnings
    Confirm.tsx     # /j/:id customer co-sign page (no login) for walk-in and booked jobs
    Receipt.tsx     # /r/:id verify + guarantee button
    Khata.tsx       # /k/:id public worker record
    Kamai.tsx       # /m/:token signed income summary
    Ops.tsx         # /ops Leaflet live map (Should)
  scripts/seed.ts demo-run.ts tamper.ts
```

### Job state machine (`domain/job.ts`)
- **Booked:** `requested → pinging → assigned → arrived → working → awaiting_confirm → completed`.
- **Walk-in:** starts at `awaiting_confirm`.
- **Side exits:** `cancelled`, `no_kaarigar` or `disputed`.
- **Guarantee callback:** a new job with `callbackOf` and `preferredWorkerId`.

---

## 5. 24-hour schedule (cut from the bottom)

| Hours | Work | Priority |
|---|---|---|
| 0–2 | Scaffold, copy reused files, catalog, seed (10 workers around a demo point, with past receipts) | Must |
| 2–5 | Domain: `job`, `receipt`, `rating`, `payer`, `geo`, `dispatch`, plus tests | Must |
| 5–9 | API: worker login and online, walk-in job and QR, customer confirm, receipt verify, Khata; booking, poll, inbox, accept, start code, finish | Must |
| 9–14 | Web: Home, Worker (with walk-in and ping), Confirm, Receipt, Khata, Book; Hindi; voice and vibration | Must |
| 14–16 | Claude diagnose and fallback picker | Must |
| 16–18 | `demo-run.ts`, `tamper.ts`, phone test over HTTPS | Must |
| 18–20 | Kamai Report (signed summary and page) | Should |
| 20–21 | Ops live map, guarantee callback, unpaid reminder link | Should |
| 21–24 | Polish, README with known limits, rehearse twice, buffer | Must |

**Cut first if late:** the Ops map, the guarantee callback, the photo reuse check, and the family live link.

---

## 6. Known limits to say out loud
- A worker could confirm their own job from a second phone. The receipt records the confirming device and the distance between the two phones, and receipts confirmed on the worker's own device are marked unverified. A later version weights an unknown customer's confirmation lower.
- Payment is self-reported. There is no SMS one-time code or payment gateway in the hackathon build.
- The AI diagnosis is advice; the catalog bounds prices.
- With fewer than about 5 online workers within 4 km, waves end as `no_kaarigar`. That is why the launch is one neighbourhood at a time, and why walk-in receipts carry value before any bookings exist.
- Data lives on one laptop, with no hosted database yet.

---

## Verification
1. `npm run typecheck` and `npm test`, covering:
   - the seeded-RNG lottery and fairness weighting;
   - waves expanding;
   - a single winner when two workers accept;
   - illegal state moves being refused;
   - payer score flags;
   - receipt and Kamai signing, and tamper detection.
2. `npm run demo-run` drives the walk-in loop and the booked loop through the API, ending with `/api/receipts/:id` reporting `valid`. Then `npm run tamper -- <id>` must make it report `invalid_signature`.
3. Run diagnose with and without `GEMINI_API_KEY` on a tap photo and a switch photo, and confirm the result is a catalog id or the picker appears.
4. Devices: `npm start` and three `localhost` windows (a secure context, so the camera and location work). For real phones, use a quick HTTPS tunnel that you install (`cloudflared tunnel --url http://localhost:8787`).
5. Rehearse the demo twice from a fresh `npm run seed`.

## 7. Setu: the bridge to HunarPass (added)

HunarGo receipts keep HunarPass cards alive, and HunarPass cards gate risky HunarGo jobs. The ideas were rated before building (Setu 8.5, against a badge import at 5.2). The design is in [SETU.md](SETU.md).
