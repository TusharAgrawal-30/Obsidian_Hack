# Hunar: proof of skill that travels with the worker

**Theme: social impact / livelihoods**

## The problem
India's informal repair workers (electricians, plumbers, masons, AC mechanics) have skill but no portable proof of it. Platforms take 20-30% and lock reputation inside their own app. Lenders and landlords cannot verify income. Households cannot tell a trained electrician from a risky one.

## The idea
Two apps that vouch for each other, so trust follows the worker everywhere and cannot be faked.

| | HunarPass | HunarGo |
|---|---|---|
| Role | Proves a skill once, on camera, witnessed by an assessor | Proves every job after, co-signed by the customer |
| Output | Signed skill card (Ed25519, QR-verifiable) | Signed receipts, work record (Khata), income report (Kamai) |
| For | Assessors, employers, training agencies | Workers and households. Zero commission, UPI straight to the worker |

**Setu (the bridge).** Each app fetches the other's public key and checks every signature itself.
- A live card unlocks risky jobs (sparking wire, tripping MCB).
- X-ray photos of each test step on real jobs keep the card live, fade it, or send it under review.
- Three clean X-ray jobs earn a signed referral to the test, so skill is earned, not bought.
- Edit one rupee on a receipt and the browser's own crypto rejects it.

## Run it (about a minute)
Needs Node 24.

    npm run hunar:setup
    npm run hunar

Open http://localhost:8790. That is the Hunar hub: one landing page and live dashboard for both apps, with a real signed receipt you can tamper with in the browser, live counts from both servers, and a door for each role (worker, customer, assessor, judge). The longer story page is at http://localhost:8790/story, and HunarPass is at http://localhost:8787. Logins: `.data/hunar-logins.txt`.
For phones: `npm run hunar -- --share`.

## Verify it works
    npm run hunar:test     # 245 tests (183 HunarPass, 62 HunarGo)
    npm run hunar:smoke    # 85 end-to-end checks across both apps, including tamper and outage cases

Live traffic from both apps is at http://localhost:8790/monitor, counted from real requests.

## What was checked in a real browser (Chrome DevTools)
- Both apps load with no console errors, and every main route returns 200.
- Walk-in loop: the worker makes a receipt QR, the customer confirms in a separate browser, a signed receipt is issued, and the worker's screen flips to "Receipt ready".
- Booked loop: a risky "sparking wire" job pings only the live-card holder, who accepts and waits on the door start code.
- Mobile (390 px wide): no horizontal overflow.
- Lighthouse on mobile (hub, story, receipt, booking, HunarPass card): Accessibility 100, Best Practices 100. The SEO score is lower on purpose, because pages are `noindex` for worker privacy.
- Security headers on both apps: CSP, nosniff, frame-deny, no-referrer.

## Demo (6 minutes)
See [docs/HUNAR.md](docs/HUNAR.md): tamper a receipt, a card that stays alive, the safety gate, earning a referral, the assessor's test, trust breaking (withdrawn card, one app down).

## Honest limits
- Payment is self-reported. No gateway or OTP yet.
- Face matching is advice. The assessor decides.
- Two of three test tasks are drafts, and the Hindi text awaits a native-speaker review.
- HunarPass has a hosted path (Supabase + Vercel). HunarGo is local-file storage for now.
- Cards and receipts show what a witness saw on one day. They are not a licence.
