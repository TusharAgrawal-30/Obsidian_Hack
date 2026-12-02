# HunarPass → business-ready platform: master plan

## Context

HunarPass (`D:\Obsidian_hacks\hunarpass`, branch `phase-1`, remote `TusharAgrawal-30/Obsidian_Hack`) is a hackathon-grade product that turns one witnessed practical test into a signed, QR-verifiable skill card for blue-collar workers. It already does more than most entrants: the worker speaks a live code (checked by ElevenLabs Scribe), follows a random challenge mid-recording, video arrives in 2-second pieces as proof the take is real time, dHash frame fingerprints catch reused videos, face embeddings advise the assessor, the card is signed with Ed25519, and the worker can delete their own data. It also has employer requests, job reports and Hindi voice.

What it lacks for a business: anyone paying, a relational data model, background processing (ffmpeg runs inside one 300 s Vercel function), automated grading, multi-trade scale, compliance, and growth loops. Competitors such as NCVET/Skill India RPL certificates, Apna/WorkIndia self-declared skills, Urban Company's in-house tests and Credly-style badges each cover one of evidence, portability or employer trust. None covers all three.

**Decisions made with you:**
- Employers and staffing firms pay.
- Evolve the current stack (TypeScript, Express, React, Supabase).
- An AI co-assessor pre-marks every video and a human assessor signs.
- This deliverable is the plan only.

**Outcome:** an employer-paid **"Verified Hire"** platform. Employers order skill verifications, agencies fulfil them, workers own portable proof, and every card is backed by video evidence, AI and human scoring, and a public audit trail.

---

## 1. Positioning: why we win

| Competitor type | What they prove | Gap we exploit |
|---|---|---|
| Govt RPL / NCVET certificates | Attended training or an exam centre | Paper, slow, no evidence an employer can watch, easy to forge |
| Job apps (Apna, WorkIndia) | Self-declared skills | Nothing verified |
| Urban Company-style in-house tests | Skill, but only inside one company | Not portable, and the worker doesn't own it |
| Digital badges (Credly, Accredible) | That a badge was issued | No evidence, built for white-collar workers |

**HunarPass promise:** *"Watch the proof in 20 seconds. If our verified worker can't do the job, we pay."* Three things together: evidence (video and timestamps), trust (signatures, public log, fraud graph) and accountability (skill warranty plus job outcomes).

---

## 2. Unique features: the competitive moat

### A. Evaluation engine
1. **AI co-assessor (Claude vision).** It marks each rubric step done, not done or can't tell, with a timestamp, a confidence and a one-line reason. The human assessor confirms or overrides each mark. The AI never signs.
2. **Blind-first calibration mode.** On a random 10% of sessions, and always for new assessors, the assessor marks before seeing the AI's marks. Disagreements are logged. This removes anchoring bias and produces the data the next item needs.
3. **"Assessors are assessed."** Hidden gold-standard videos are seeded into review queues. Each assessor gets an agreement score (Cohen's κ against gold and against peers) and a calibration badge. Assessors who drift lose signing rights until they recalibrate. The card shows the assessor's calibration grade.
4. **Random second review.** About 5% of issued cards are re-reviewed by a different agency's assessor, blind. Disagreement opens an audit case.
5. **Skill levels per trade, not pass/fail.** L1 is the task (today's rubrics). L2 is fault-finding: the worker diagnoses a planted fault, such as a board wired wrong or a leaking joint. L3 is a timed job under a site-like constraint. Diagnostic tests are something no competitor does.
6. **A separate safety score.** Safety-critical steps (isolation, PPE, pressure release) are scored on their own and shown prominently. Failing any safety step fails the test, whatever else was done.
7. **Speed percentile.** The time from the first step to the last marked step is compared with everyone who passed the same rubric, for example "faster than 72% of verified plumbers".
8. **Trade-aware live challenges.** Besides the body gestures in `live.ts`, a challenge can be "show the stripped end to the camera" or "tap the coupler twice". This ties the anti-replay proof to the work itself.
9. **Practice mode (free for workers).** The worker records practice runs at home. The AI co-assessor gives step-by-step feedback in Hindi and other languages, with nothing signed. This drives worker acquisition and readiness, and fewer failed paid tests means happier employers.

### B. Trust layer
10. **Public transparency log.** Each issued or withdrawn card is appended to a Merkle log in the style of Certificate Transparency, with a signed tree head published daily. Anyone can prove a card was not back-dated or silently removed. No skill-credential vendor in India offers this.
11. **W3C Verifiable Credentials 2.0 export and a DigiLocker push.** The card also exists as a standard VC (Ed25519, `did:web:hunarpass.in`). With consent it is pushed to the worker's DigiLocker.
12. **Offline-verifiable QR.** The QR carries a compact signed payload: card id, display name, trade, level, outcome, date and key id. A verifier app checks it with no internet, which suits rural sites. Online verification adds the video proof and the revocation status.
13. **Key rotation with key ids.** Each signature names its key. Old keys stay published, so rotation never invalidates past cards (fixes a limit in today's README).
14. **Cross-agency fraud graph.** It links video fingerprints, face lookalikes (opt-in), device fingerprints, phone hashes and assessor IDs across organisations. Rings such as "one assessor plus many lookalike workers" surface to the trust and safety team.

### C. Employer value
15. **Proof Reel.** A 20–30 second auto-cut of the moments the assessor marked: each step's timestamp plus or minus 2 s, with captions. Employers watch the proof without the full video. Faces are blurred unless the worker consents.
16. **Skill Warranty.** If an employer reports a poor job on the same skill within 30 days and an audit confirms it, the employer gets the credit back and the worker gets a free retest. This turns the existing job reports (`feedback.ts`) into a paid guarantee.
17. **Verified talent pool.** Workers opt in to be found by trade, level, district, languages and availability. Employers pay to unlock contact details, with the worker's consent each time, by WhatsApp.
18. **Bulk and API.** Employers upload a CSV of 500 workers to verify. A REST API with webhooks (`card.issued`, `card.flagged`, `card.withdrawn`) connects to ATS and HRMS tools, with ready-made connectors for Darwinbox, Keka and Zoho Recruit.
19. **Skill Health on each card.** A live trust score made from job outcomes, how recent the card is and the assessor's calibration. Cards expire to a "refresh recommended" state after 24 months.

### D. Worker value
20. **WhatsApp-first delivery.** Cards, delete links, test reminders and practice feedback arrive by WhatsApp (Business API through Gupshup or Meta Cloud API), and workers log in with a phone OTP.
21. **Voice-first in eight languages.** Hindi, plus Marathi, Tamil, Telugu, Kannada, Bengali, Gujarati and Odia. Spoken-code digits already handle Kannada; extend `spoken-code.ts` to all eight. A native-speaker review is required before each language goes live.
22. **Skill Passport.** All of a worker's cards on one shareable page with a level-up path ("next: Plumber L2, practise here").
23. **Data ownership.** Keep the existing delete-link model, and add a data export and consent history the worker can see.

---

## 3. Business model

- **Employers (the payers).** Pay-as-you-go at about ₹299 per L1 verification and ₹499 per L2 or L3. Subscription plans:
  - Starter: ₹4,999 a month for 25 verifications.
  - Growth: ₹19,999 a month for 120, plus the talent pool.
  - Enterprise: custom pricing with the API, SSO and an SLA.

  The Skill Warranty is included on Growth and above. Talent-pool contact unlocks are ₹49 each, or included in the plan.
- **Agencies (the supply side).** Paid per completed test (about 55–60% of the fee) through monthly Razorpay payouts, plus a bonus for a high calibration grade. This makes HunarPass a marketplace with a take rate, not just SaaS.
- **Workers.** Always free: practice, cards and the passport.
- **Payments.** Razorpay for subscriptions, prepaid credits (wallet) and GST invoices. RazorpayX for agency payouts. A ledger table in our database is the source of truth, reconciled against Razorpay webhooks.
- **Unit economics to measure in the pilot:** AI cost per test (target under ₹25), storage per test, assessor minutes per test (target a 5× cut through AI pre-marks), CAC, the take rate and the warranty claim rate.

---

## 4. Product surfaces (portal map)

| Surface | Users | Key screens |
|---|---|---|
| Marketing site (`hunarpass.in`, indexed, SEO) | Everyone | Home, Employers, Agencies, Workers, Pricing, Trades, Trust & Transparency, Docs, Blog, Contact sales |
| Verify (`/c/:id`, today's CardPage) | Anyone | Card, Proof Reel, Skill Health, log inclusion proof, offline QR |
| Worker PWA | Workers | Phone OTP, Passport, Practice, Record (today's RecordPage), My data / delete |
| Agency console | Agency admins, assessors | Request queue, Start session (StartPage), Review with AI marks (ReviewPage), Calibration, Cards to review, Payouts, Team |
| Employer console | Employer admins, hiring managers | Order verifications, bulk CSV, Request tracker, Talent pool, Job reports and warranty claims, Billing, API keys and webhooks, Team and SSO |
| Ops / Trust & Safety console | HunarPass staff | Fraud graph, audits and second reviews, gold-video library, rubric studio (draft → reviewed → published versions), agency onboarding, refunds, log monitor |
| Developer portal | Integrators | OpenAPI docs, sandbox keys, webhook tester |

---

## 5. Architecture: evolving the current stack

```
web/ (React 19 + Vite, React Router, TanStack Query; PWA)  ──►  api/ (Express 5 on Vercel, bom1)
                                                                 │  enqueue jobs (pg-boss)
Supabase (ap-south-1): Postgres + Storage + Auth  ◄──────────────┤
                                                                 ▼
                              worker/ (Node 24 container on Fly.io/Railway, Mumbai):
                              ffmpeg, frame hashing, face frames, Scribe, Claude co-assessor,
                              Proof Reel render, log append, webhooks, WhatsApp, payouts
```

- **Monorepo** (npm workspaces):
  - `packages/domain`: today's `server/domain/*` pure functions and tests, moved unchanged.
  - `apps/api`: today's `server/` routes, split by area.
  - `apps/worker`: new; takes over `media.ts`, `scribe.ts`, `reuse.ts` and the AI work.
  - `apps/web`: today's `web/`.
  - `packages/rubrics`: today's `rubrics/` plus a versioned schema.
- **Video processing leaves the request path.** `POST /sessions/:id/process` enqueues a job and the UI polls or subscribes (Supabase Realtime). This removes the 300 s Vercel limit and `processingElsewhere` lease hacks; the queue's job state replaces them.
- **Queue:** pg-boss on the same Postgres, so there is no new infrastructure. Retries, dead-letter and per-job idempotency keys.
- **Auth:**
  - Staff: Supabase Auth with email and password, mandatory TOTP for assessors and admins, and SAML SSO for Enterprise.
  - Workers: phone OTP through MSG91 or WhatsApp.
  - Migrate the existing scrypt hashes on first login, and keep the account lockout but per IP plus account (fixes the lock-out-by-email limit).
- **Authorization:** role-based (owner, admin, assessor, hiring manager, viewer, ops) and enforced in the API. Postgres RLS is defence in depth, keyed on `org_id`.
- **Storage:** private Supabase Storage buckets per kind (raw video, frames, photos, reels), short-lived signed URLs (keep the existing 10 minutes), and lifecycle rules (raw video kept for 24 months by default, configurable per contract).
- **Observability:** Sentry (web, API and worker), pino structured logs to a log drain, OpenTelemetry traces across API → queue → worker, uptime checks, and a status page.
- **CI/CD:**
  - GitHub Actions runs typecheck, unit tests (`node --test`), the existing API test with ffmpeg videos, and Playwright end-to-end tests (fake camera via `--use-file-for-fake-video-capture`).
  - Preview deploys per PR, staging and prod environments, and Supabase migrations through the CLI.
  - Keep `.whackiest` commit types.
- **Performance:**
  - The verify page is server-rendered or static-cached at the edge.
  - Face models stay self-hosted (already the case).
  - The upload path uses resumable chunk uploads straight to Storage, so the API no longer proxies bytes.

### Data model (relational; replaces the JSON `doc` columns in `supabase/schema.sql`)

| Area | Tables |
|---|---|
| Accounts | `organisations` (kind: agency, employer, platform), `users`, `memberships` (org, user, role), `workers` (phone hash, consent flags, languages, district) |
| Content | `rubrics` and `rubric_versions` (immutable once published; `trade`, `level`, `steps`, translations, `safety_steps`) |
| Testing | `requests`, `sessions`, `recordings`, `chunks`, `assessments`, `step_marks` (source: ai, assessor or second review; mark; at_s; confidence; reason), `ai_runs` (model, tokens, cost, latency, raw JSON) |
| Cards | `credentials` (signed payload, key id, log index), `signing_keys`, `transparency_log` (leaves, tree heads) |
| Outcomes | `job_reports`, `warranty_claims`, `audits`, `calibration_items` and `calibration_results` |
| Money | `plans`, `subscriptions`, `wallet_ledger` (double-entry), `invoices`, `payouts` |
| Integration | `api_keys`, `webhooks`, `webhook_deliveries` |
| Graph | `fraud_signals` (kind, value hash, assessment) |
| Compliance | `consents`, `audit_events` (append-only, who did what), `deletion_requests` |

Migration: write a one-off script that reads the existing `doc` JSON tables and `.data/db.json` into the new tables, and keep card ids and signatures intact so already-printed QR codes still verify.

---

## 6. AI co-assessor: detailed design

- **Input.** `writeThumbnails` in `media.ts` already makes 1 frame per second at 360 px. Raise this to 512 px, and send up to ~100 frames per call:
  - For takes under 100 s, send every frame.
  - For longer takes, sample evenly and densify around motion peaks using the dHash difference between frames from `fingerprint.ts`.
  - Label each frame with its second in the text (`t=37s`).
  - **Blur faces before sending.** Reuse the client-side blur from `web/src/face.ts` or a server-side equivalent, because marking steps does not need identity. This narrows what leaves the system.
  - Also send the rubric version's steps, the setup and the trade-specific "what done looks like" guidance, a new rubric field written by trade experts.
- **Model and call.** `claude-opus-5-5` through `@anthropic-ai/sdk` with `messages.create`:
  - Set `output_config.effort` to `medium` explicitly.
  - Set `output_config.format` to a JSON schema: an array of `{stepId, mark, atS, confidence, reason}`, plus `overallNotes` and `safetyConcerns`.
  - Turn on server-side refusal `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`), and check `stop_reason` before parsing.
  - Put the system prompt and rubric block first with `cache_control` so the per-rubric prefix is cached; only the frames change per call.
  - Thinking stays adaptive (it can't be disabled on this model).
- **Cost.** About 100 frames at 512 px is roughly 30–60k input tokens, which at $4 per million tokens is about $0.12–0.25 per test. That is within the under-₹25 target. Measure the real figure in the pilot from `usage` stored in `ai_runs`. Practice-mode runs, which nobody waits on, go through the Message Batches API at 50% cost.
- **Guardrails:**
  - Validate the AI's marks with `score.ts` (`timesOutOfRange`, `testsWithoutTime`) and drop invalid ones.
  - AI confidence below a threshold becomes `cant_tell`.
  - The AI cannot set `samePerson`, cannot issue and cannot override a safety failure marked by the human.
  - Every AI mark and every human override is stored, which builds the training and eval set.
- **Quality loop:**
  - Build an eval set of about 300 assessor-labelled videos across trades, made with partner ITIs; the gold videos double as calibration items.
  - Track per-step agreement between the AI and the final mark, and ship rubric or prompt changes only when agreement on the held-out set does not drop.
  - Show the AI's agreement rate per rubric in the ops console.
- **Disclosure.** The card says "Steps pre-marked by AI, confirmed by a named assessor." The consent screen says frames, with faces blurred, are processed by an AI provider.

---

## 7. Compliance, security and trust operations

- **DPDP Act 2023 (India):**
  - Itemised consent per purpose (test, face comparison, AI processing, talent pool, DigiLocker), with withdrawal.
  - A grievance officer and a Data Protection Officer contact.
  - 72-hour breach procedure.
  - Data held in India (Supabase ap-south-1, Vercel bom1, worker in Mumbai).
  - The child-age check exists; this plan adds no new handling for minors.
- **Biometric minimisation.** Face embeddings are stored only when the agency enables face search (as today), and deleted with the worker's data.
- **Security:**
  - Keep the current CSP and headers.
  - Add rate limits per IP and per key, and a WAF (Vercel firewall).
  - Keep signing keys in a KMS (Vercel KMS or AWS KMS) instead of an env PEM.
  - Secret scanning in CI, a yearly third-party penetration test, and a bug bounty page.
  - Run `/security-review` before each phase ships.
- **Legal pages:** Terms (employer, agency, worker variants), Privacy, Warranty terms, Assessor code of conduct, Acceptable use.
- **Trust and safety runbooks:** suspected impostor, a reused-video ring, an assessor misconduct appeal, and the worker appeal of a "not passed" result (a new feature: the worker can request a second review once).

---

## 8. Phased roadmap (about 6 months with 3–4 engineers)

| Phase | Weeks | Ships | Exit criteria |
|---|---|---|---|
| 0. Harden | 1–3 | Monorepo split, relational schema plus migration script, pg-boss queue with a worker container, Sentry/OTel, Playwright end-to-end tests, KMS keys with key ids, staging environment | All current tests and smoke checks pass on the new stack, and existing cards still verify |
| 1. Revenue core | 4–8 | Employer console v2, Razorpay plans and wallet, GST invoices, agency payouts ledger, WhatsApp delivery, worker phone OTP, marketing site and pricing | A paid order flows end to end in staging with Razorpay test keys |
| 2. AI co-assessor | 7–12 | Claude pre-marking, blind-first mode, gold videos and calibration scores, Proof Reel, eval harness | AI/human agreement at or above an agreed bar on held-out videos; review time per test down at least 3× in the pilot |
| 3. Trust layer | 11–15 | Transparency log, VC 2.0 export, offline QR, DigiLocker (needs an issuer partnership; start the application in phase 0), fraud graph v1, random second review | An outside verifier reproduces a log inclusion proof |
| 4. Marketplace | 14–20 | Talent pool, Skill Warranty and claims, bulk CSV, public API and webhooks, ATS connectors, Skill Health | First 5 paying employers, warranty claim rate measured |
| 5. Scale | 18–26 | L2 fault-finding rubrics for the 3 trades, 5 more trades (welder, carpenter, painter, AC technician, tile setter), 8 languages, practice mode with batch AI, rubric studio | Every published rubric reviewed by a trade assessor (no drafts live) |

Start the non-engineering work in parallel from week 1:
- Trade-expert rubric reviews (pipe-joint and brick-course are still drafts).
- An ITI and NGO agency pilot (3 agencies, 2 employers).
- Native-speaker reviews of each language.
- The DigiLocker issuer application.
- Company incorporation and GST registration.

---

## 9. Existing code to reuse (do not rewrite)

- `server/domain/credential.ts`: canonical JSON and Ed25519 signing. Extend the payload with `kid`, `level` and `logIndex`.
- `server/domain/fingerprint.ts` and `server/reuse.ts`: reuse detection, which also feeds the fraud graph and the AI frame sampling.
- `server/domain/live.ts`: challenges; add the trade-aware ones.
- `server/domain/spoken-code.ts` and `server/scribe.ts`: extend the digit words to eight languages.
- `server/domain/score.ts`: outcome and blockers; add the safety score and the AI-mark validation.
- `server/domain/feedback.ts`: poor-streak logic; it becomes the warranty claim trigger.
- `server/domain/deletion.ts`, `session.ts`, `face.ts`, `request.ts`: keep as is.
- `server/media.ts`: moves to the worker unchanged, plus a `writeProofReel` (ffmpeg concat of the marked segments).
- `web/src/pages/*`, `i18n.ts`, `voice.tsx`, `face.ts`: become the agency and worker surfaces; restyle with the design system.
- `scripts/smoke.ts` and `scripts/tamper.ts`: keep as release gates.

---

## 10. Success metrics

- North star: **verified hires per month**, meaning cards issued from paid employer requests.
- Supporting metrics:
  - Time from request to card (target under 48 h).
  - Assessor minutes per test.
  - AI/human agreement.
  - Fraud catches.
  - Warranty claim rate (target under 3%).
  - Employer repeat rate.
  - Gross margin per test.
  - Share of workers who opt in to the talent pool.

---

## Verification (how each phase is proven)

1. `npm run typecheck` and `npm test` in every workspace. The existing full-server test with ffmpeg-made videos must stay green after the monorepo split.
2. Playwright end-to-end tests with a fake camera cover the whole journey: employer orders → agency accepts → worker records → AI pre-marks → assessor signs → card verifies → employer files a job report → warranty claim.
3. `npm run smoke -- <staging-url>` and `npm run tamper -- <id>` against staging on every deploy. The tamper check must show `invalid_signature`.
4. Migration dry run: copy prod JSON into staging, migrate, and confirm every old card id still verifies and old delete links still work.
5. AI eval: run the held-out video set, report per-step agreement and cost per test from `ai_runs`, and block release on a regression.
6. Payments: Razorpay test mode for subscription, wallet top-up, refund and payout webhooks, with the ledger balancing to zero.
7. Load: k6 at 200 concurrent recordings (chunk uploads) and 1,000 card verifications per second on the verify page.
8. Security: `/security-review` and a penetration-test checklist before the public launch.
