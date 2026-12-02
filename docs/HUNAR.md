# Hunar: HunarPass + HunarGo

**HunarPass proves a skill once. HunarGo proves it on every job after. Setu (सेतु, "bridge") makes each one check the other.**

| | HunarPass (this repo's root) | HunarGo (`hunargo/`) |
|---|---|---|
| For | Assessors at training agencies, employers | Daily-wage repair workers and the households who hire them |
| Proves | One practical test, witnessed on camera | Every repair job, co-signed by the customer on their own phone |
| Signs | A card (Ed25519) | Receipts, field records, referrals (its own Ed25519 key) |
| Runs on | http://localhost:8787 | http://localhost:8790 |

Neither app takes the other's word. Each one fetches the other's public key and checks every signature itself.

## Run it

You need Node 24. From the repo root:

```powershell
npm run hunar:setup
```

That installs both apps, builds both web apps, and seeds them (about a minute). Then:

```powershell
npm run hunar
```

Open http://localhost:8790 (the story page) and http://localhost:8787. Logins for both apps are in `.data/hunar-logins.txt`. The assessor password changes on every seed.

For phones, run `npm run hunar -- --share`. It opens a public HTTPS link for each app (localhost.run over ssh) and puts those links in every QR code and cross-link. The links change on each start.

`npm run hunar:seed` resets the demo at any time. `npm run hunar:test` runs both test suites. `PASS_PORT` and `GO_PORT` move the ports.

`npm run hunar:smoke` checks the whole bridge end to end in about a minute: both apps on spare ports with throwaway data (your demo data is not touched), every link between them, and the ways trust is meant to break (a withdrawn card, edited records, one app down). Run it before presenting.

Before presenting on phones, open both `--share` links on each phone once. The free tunnel can be slow on first load (localhost.run serves one tunnel per laptop fast and throttles the second); after that the app files are cached on the phone.

## Live monitor

**http://localhost:8790/monitor** (or the HunarGo `--share` link + `/monitor`; `npm run hunar` prints it, and HunarPass `/monitor` leads there). One page for both apps, refreshed every 2 seconds:

- **Requests per minute**, per app, with a 30-minute chart.
- **Failed requests** (any 4xx or 5xx, server errors counted apart) and the error rate.
- **Response time**: average and P95 per minute, plus P50/P99/slowest over 5 minutes.
- **Active devices**: phones and browsers seen in the last 5 minutes. A phone using both apps counts once.
- A **live request log** (new rows flash as they arrive), the busiest routes, and each server's health: uptime, memory, event-loop delay, traffic mix.

Every number is counted by the servers from the requests they actually handle (`server/monitor.ts`, the same file in both apps). Nothing is entered by hand or simulated. The dashboard's own refreshes are not counted, so watching it does not move it. The log never shows ids, phone numbers or IP addresses: ids become `:id`, and a device is a keyed hash of IP address and browser that stays on the server. Each app also serves its own numbers as JSON at `/api/metrics`.

To show it to a judge: open `/monitor` on a laptop, hand them a phone with the HunarGo link, and let them sign in with a wrong PIN, book a job, open a card. Each action appears in the log within 2 seconds, and the wrong PIN shows as a failed request.

## What flows between them

```
HunarPass test ──signed card──▶ HunarGo checks it ──unlocks──▶ risky jobs (sparking wire, MCB tripping)
      ▲                                                              │
      │                                                X-ray receipts│ (a photo of each test step, on the real job)
      │                                                              ▼
 assessor checks ◀── signed referral ◀── 3 clean X-ray jobs    signed field record ──▶ shown on the HunarPass card
 the referral, opens                     (worker without                                (HunarPass re-applies its
 a real test                              a card yet)                                    own review rule)
```

| Link | From → to | Checked by | Where to see it |
|---|---|---|---|
| Card | HunarPass → HunarGo | HunarGo, against `HUNARPASS/api/keys` | HunarGo worker page, Setu panel; public `/p/:id` |
| Card withdrawn | HunarPass → HunarGo | HunarGo, on every pulse check | The safety gate closes; relinking refused |
| Field record | HunarGo → HunarPass | HunarPass, against `HUNARGO/api/keys` | "Since the test" strip under every HunarPass card |
| Referral | HunarGo → HunarPass | HunarPass, against `HUNARGO/api/keys` | `HUNARPASS/g/:id`, where an assessor starts the test |
| Card link | HunarPass card page → HunarGo | HunarGo | "Find repair work with this card" fills in `/w?card=` |

## The 6-minute demo

Seed first (`npm run hunar:seed`), then `npm run hunar`. Three browser windows help: HunarGo worker, HunarGo customer (a private window), HunarPass.

1. **The story (30 s).** http://localhost:8790. Scroll to "Edit one rupee". Change 420 to 4200 and the receipt breaks in the browser's own crypto.
2. **A card that stays alive (60 s).** Click "Ramesh's HunarPass card" at the bottom. The HunarPass card is valid. Under it, "Since the test" shows his 40 HunarGo jobs. HunarGo signed them, HunarPass checked the signature. Now open `/c/c_demo02suresh`: his last three jobs came back, so HunarPass's own rule flags the card for an assessor.
3. **The safety gate (60 s).** HunarGo, sign in as Ramesh (9800000001, PIN 1234). His wire-joint card is live and unlocks "Sparking or burnt wire". Book that job as a customer in the other window: only card holders are pinged.
4. **Earned, not bought (2 min).** Sign in as Mohan (9800000008). He has no card, and 2 of the 3 clean X-ray jobs a referral needs. Do one walk-in job for "Switch board" with a photo per step, and have the customer window confirm it. Mohan's Setu panel now offers the referral. Open it, then tap "Show this to a HunarPass assessor".
5. **The assessor's side (60 s).** On HunarPass, sign in as Kavita Rao (`.data/hunar-logins.txt`) and open the referral link again. HunarPass shows what it checked: signature, expiry, 3 clean jobs. Fill in the full name and ID, then press "Start the test". That opens the normal HunarPass recording page.
6. **Withdrawal travels (30 s).** On any seeded card, Kavita can choose "Withdraw this card". Reload the worker in HunarGo: the card shows withdrawn and the gate is closed.

To show tampering on the HunarPass side: `npm run tamper -- c_demo03anita`. HunarPass says the card changed, and HunarGo reports `card_changed` for it.

## Where the bridge lives

| File | What |
|---|---|
| `server/setu.ts` | HunarPass routes `/api/setu`, `/api/setu/field/:id`, `/api/setu/referral/:id`. Fetches only `HUNARGO_URL`, refuses redirects, 8-second timeout |
| `server/domain/setu.ts` (+ test) | What HunarPass accepts: field record and referral shapes, its own review rule, referral rules |
| `web/src/setu.tsx`, `setu.css` | The "Since the test" strip under the card, the `/g/:id` referral page, the HunarGo link in the masthead |
| `scripts/hunar.ts` | Runs both apps, each pointed at the other; `--share` adds public links |
| `server/monitor.ts` (+ test) | Request counting for the live monitor. Copied in `hunargo/server/`; HunarGo's `server/dashboard.ts` merges both apps for `/monitor` |
| `scripts/hunar-smoke.ts` | `npm run hunar:smoke`: the end-to-end check of both apps, the bridge and the monitor |
| `scripts/hunar-seed.ts` | Seeds HunarGo with cards signed by HunarPass's key, and copies those cards into HunarPass |
| `hunargo/docs/SETU.md` | HunarGo's side: X-ray receipts, card pulse, referral, safety gate |

The bridge is kept apart from HunarPass's own files. Only `server/app.ts` (one mount) and `web/src/main.tsx` (two routes, one link) were touched, so the rest of HunarPass works and changes as before.

Environment, when running the apps separately:

| App | Variable | Meaning |
|---|---|---|
| HunarPass | `HUNARGO_URL` | Where HunarPass reads HunarGo (server to server) |
| HunarPass | `HUNARGO_PUBLIC_URL` | HunarGo's address in links, if different |
| HunarGo | `HUNARPASS_URL` | Where HunarGo reads cards and the key |
| HunarGo | `HUNARPASS_PUBLIC_URL` | HunarPass's address in links, if different |
| HunarGo | `GEMINI_API_KEY` | Optional. Photo diagnosis and X-ray pre-marks (Google AI Studio free tier) |

## Known limits

- HunarGo matches a card to a worker by first name. A real version would match the phone number HunarPass verified at the test.
- HunarPass shows the field record and re-applies its review rule, but it does not yet put a card under review by itself. An assessor decides.
- A referral carries only the worker's first name and last initial. The assessor types the full name from the photo ID.
- The seeded cards have no test video on this laptop. Their card pages say so.
- Both apps keep data in local files. The `--share` links are free tunnels that change on every start, and the second one can be slow on first load.
