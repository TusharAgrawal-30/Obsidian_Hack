# Setu (सेतु): the bridge between HunarPass and HunarGo

**HunarPass proves a skill once. HunarGo proves it every day. Setu makes each one feed the other.**

## The problem with each app alone

- **HunarPass** gives a worker a signed card after one witnessed practical test. A card from April says nothing about November. PMKVY certificates lost their value the same way: nothing kept checking them.
- **HunarGo** builds a work record from customer-signed receipts. A customer can't see inside a wall, though. "Fan works now" doesn't show whether the joint behind the switchboard was taped.

## Ideas considered (rated before building)

Weights as in [PLAN.md](PLAN.md): usefulness 30%, novelty 25%, buildable in the hours left 20%, demo impact 15%, business 10%.

| Idea | Useful | Novel | Build | Demo | Biz | Score |
|---|---|---|---|---|---|---|
| Import the HunarPass badge into HunarGo profiles | 6 | 2 | 10 | 4 | 5 | 5.2 |
| Demand-driven testing: book HunarPass tests where HunarGo sees shortages | 7 | 6 | 7 | 5 | 8 | 6.6 |
| Customer-witnessed micro-tests during real jobs | 7 | 8 | 5 | 7 | 5 | 6.6 |
| **Setu: X-ray receipts + living card + earned referral + safety gate** | 9 | 9 | 7 | 9 | 8 | **8.5** |

Setu takes the strongest part of the other three: demand stats go into the referral, and the X-ray is a micro-test that the customer witnesses.

## The five parts

1. **Card link (HunarPass → HunarGo).** A worker pastes their HunarPass card link. HunarGo checks the Ed25519 signature itself, against HunarPass's `/api/keys`. It also checks that the first name on the card matches the account, and that the card isn't linked to another worker.
2. **X-ray receipt.** On a job covered by a HunarPass rubric, the worker photographs each rubric step before closing up, for example "power off", "twisted tight", "copper covered" and "lamp test" for wiring.
   - Gemini pre-marks each photo with the marks a HunarPass assessor uses: `done`, `not_done` or `cant_tell`.
   - One photo can't be used for two steps.
   - Booked jobs can't be finished until every step is photographed.
   - The customer sees the photos before confirming. The confirmed receipt carries the hash and mark of each step inside its signature.
3. **Living card (pulse).** Each X-ray receipt is a field proof. It becomes a HunarPass-format job report (`{job, rating, reason, at, by}`) once its 30-day guarantee ends with no callback. A callback counts as a poor report at once. The card status follows from these reports:

   | Status | When | Pinged for gated jobs |
   |---|---|---|
   | `live` | A field proof within the last 90 days | yes |
   | `test_only` | No field proof yet, but the card is under 180 days old | yes |
   | `fading` | No proof for 180 days | no |
   | `under_review` | HunarPass's own rule: 3 poor reports in a row | no |
   | `revoked` | Withdrawn by HunarPass | no |

   The public page `/p/:credentialId` shows the test day and the field life side by side.
4. **Earned referral (HunarGo → HunarPass).** A worker without a card can earn their place at the HunarPass test with field work. They need 3 clean X-ray jobs: customer on site, nothing came back, and no step marked `not_done`.
   - The reward is a HunarGo-signed referral (`/f/:id`, valid 60 days).
   - It lists the receipts it rests on, and local demand: jobs of that kind within 3 km in the last 30 days, and how many live card holders serve them.
5. **Safety gate.** Gated jobs ("sparking or burnt wire", "MCB keeps tripping") are pinged only to workers whose wire-joint card is `live` or `test_only`.

## The loop

```
HunarPass test ──signed card──▶ linked on HunarGo ──unlocks──▶ risky jobs
      ▲                                                          │
      │                                            X-ray receipts│
 signed referral ◀── 3 clean X-ray jobs                         ▼
      │                                     job reports keep the card live,
      └──────────── workers without a card   or send it to under_review
```

## Where it lives

| File | What |
|---|---|
| `catalog/setu.json` | Rubrics: HunarPass task, HunarGo issues covered, gated issues, field steps |
| `server/domain/setu.ts` (+ tests) | Pure rules: X-ray completeness, field reports, pulse, referral, card id parsing, name match |
| `server/domain/feedback.ts` | Copied from HunarPass, so the review rule is the same in both apps |
| `server/passcard.ts` | Card check against each card's own issuer: `HUNARPASS_URL` for real cards, the local demo issuer for seeded ones |
| `server/xray-ai.ts`, `server/gemini.ts` | Gemini co-assessor marks for one step photo (free tier, REST) |
| `server/routes.ts` | `/jobs/:id/xray/:step`, `/worker/cards`, `/worker/setu`, `/worker/referral`, `/referrals/:id`, `/pulse/:id` |
| `web/src/setu.tsx`, `pages/Pulse.tsx`, `pages/Referral.tsx` | Pass badges, X-ray checklist and gallery, Setu panel, public pages |

## Connecting the real HunarPass

Set `HUNARPASS_URL=http://localhost:8787` (or the deployed address) before `npm start`. HunarGo then fetches only that host, at `/api/keys` and `/api/credentials/:id`, with redirects refused and an 8-second timeout. A demo issuer on this laptop signs the seeded cards (`.data/hunarpass-demo-key.pem`). Each linked card remembers its issuer, so seeded demo cards and real HunarPass cards work side by side, and each pulse page says which one it is.

### Tested against real HunarPass code (2 Dec 2026)

- **On port 8787** (the HunarPass demo running from `demo-phase-3`): HunarGo read the key (fingerprint `b708 1899 f4b8 cffb`). Seeded cards still verified, and an unknown card gave a clean `card_not_found`. Its existing cards belong to placeholder workers ("Spare …"), so none matched a HunarGo worker. A card for "Mohan Shinde" (`c_zcu2EcIX66oz`) was issued there through its own API with a generated test video, and linked to Mohan in HunarGo: the signature checked out against HunarPass's key, the card showed `live`, and the pulse page links back to it on 8787. HunarPass refuses footage it has seen before (`reused_video`), so each extra test card needs a new video pattern.
- **On a second, unmodified copy of HunarPass (port 8788, data kept outside the repo):** one wire-joint card was issued for "Mohan Shinde" through HunarPass's own API (assessor sign-in, video, review). Then:
  - Ramesh pasting it got `name_mismatch`. Mohan linked it and the card showed `live`, which unlocked the gated jobs. The key fingerprint matched `/api/keys`.
  - After HunarPass revoked the card, HunarGo showed `revoked`, closed the gate, and refused to link it again (`card_revoked`).
  - After the card's task was edited on HunarPass and the revocation removed, HunarGo reported `card_changed` from its own signature check. It kept the card revoked.

## Known limits

- The name match uses the first name only. A real version would match the phone number HunarPass verified at the test.
- Alone, a demo issuer stands in for HunarPass. Run from the repo root (`npm run hunar`), the seeded cards are real HunarPass cards, and HunarPass reads each card's signed field record and checks referrals itself. See [../../docs/HUNAR.md](../../docs/HUNAR.md).
- The X-ray AI is advice. Without `GEMINI_API_KEY`, photos are stored unmarked (`cant_tell`, "not AI-checked"), and a step can't count as `not_done`.
- The seeded X-ray receipts have hashes but no photo files, so their pages show "Photo kept by HunarGo".
