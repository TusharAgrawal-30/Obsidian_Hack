# HunarPass

A record of one practical skill test. A worker does a task on camera, a named
assessor reviews it, and the result is a signed card that anyone can check by
scanning a QR code.

The card says what a witness saw on one day. It is not a licence.

## With HunarGo

`hunargo/` is HunarGo, a repair app where workers carry their HunarPass cards. Each app checks the other's
signatures: HunarGo verifies cards, and HunarPass shows every card's jobs since the test and accepts referrals
from workers who earned a test with field work. To run both together:

```powershell
npm run hunar:setup
```

```powershell
npm run hunar
```

See [docs/HUNAR.md](docs/HUNAR.md) for what flows between them and a six-minute demo.

## What happens in a test

1. A signed-in assessor opens a session and records which photo ID they checked.
2. The assessor takes the worker's photo on their own phone.
3. The worker records the task in one take, holding up and speaking a four-digit
   code. Partway through, the app shows a random instruction to perform.
4. The server receives the video in two-second pieces as it is recorded, checks
   the spoken code, and compares the frames with earlier videos.
5. The assessor marks each step, says whether the person in the video is the
   person in the photo, checks that faces are blurred on the card photos, and
   signs.
6. The card is signed with Ed25519. The issuing organisation can withdraw it.
7. The assessor gives the worker two links: the card, and a private link that
   lets the worker delete their own data.

The worker's screens, the step list and the card can be shown in Hindi, and each
step can be played aloud in English or Hindi.

## Tasks

| Task                                                                                      | Trade       | Status   |
| ----------------------------------------------------------------------------------------- | ----------- | -------- |
| Join two wires, then prove the joint holds and conducts                                   | Electrician | Reviewed |
| Join two threaded pipes with a coupler, then prove the joint does not leak under pressure | Plumber     | Draft    |
| Lay one course of bricks in cement mortar, then prove it is level and plumb               | Mason       | Draft    |

Draft tasks have not been reviewed by a trade assessor. Their cards say so. Each
task is a file in `rubrics/`, checked when the server starts.

## Employers

An employer account can ask its linked agency to test a named worker. The agency
sees the request in its queue and starts a session from it, and the employer's
list shows when the card is issued. During the pilot each employer has 10 free
requests; cancelling a request the agency has not started gives the request
back. No payment is taken.

The worker's mobile number is optional, seen only by the agency, and removed
once the card is issued.

## Job reports

After a card is issued, the employer who asked for the test can report each job the worker did for them as good or poor. A poor report needs a reason, and each job can be reported once. Three poor reports in a row flag the card: the signing agency sees it under "Cards to review" and either keeps it, with a note, or withdraws it. Nothing is withdrawn automatically.

The public card shows only the counts, and says when the issuer is reviewing it. Reports are not part of the signed card, and deleting the worker's data removes them.

## Spoken instructions

The recording page reads the instructions aloud when the camera is turned on, and speaks the random instruction when it appears. Nothing plays while the worker says the code. The worker can mute the voice or hear a line again.

## Deleting data

The private link opens a page where the worker can delete their data. This
removes the video, the photo and every frame taken from them, and clears the
worker's name. The card then shows that the worker deleted it.

Kept after deletion: the fact that the card existed, the step marks, and a
fingerprint of the video frames, so the same video cannot be reused for someone
else.

## Run it on your computer

You need Node 24. ffmpeg comes with the install.

```powershell
npm install
```

```powershell
npm run add-member -- --org "My Agency" --email you@example.com --name "Your Name"
```

```powershell
npm run build
```

```powershell
npm start
```

Open http://localhost:8787. The account password is printed once by
`add-member`. For an employer account, add
`--kind employer --agency "My Agency"`, naming an agency that already exists.
The face models are copied from the installed package during the build, so the
browser downloads nothing from other sites.

With no `.env` file everything is stored in the `.data` folder. For two-process
development, run `npm run dev` and `npm run dev:web`.

## Settings

Put these in a file named `.env` in this folder, one `NAME=value` per line.
Never commit it.

| Name                                        | Needed   | What it is                                                                                                                             |
| ------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Hosted   | Database and file storage. Set both or neither.                                                                                        |
| `SIGNING_KEY_PEM`                           | Hosted   | Ed25519 private key that signs cards. Changing it makes every earlier card fail its check.                                             |
| `AUTH_SECRET`                               | Hosted   | A long random string that signs sign-in cookies and the workers' delete links. Changing it breaks every delete link already given out. |
| `ELEVENLABS_API_KEY`                        | Optional | Checks the spoken code. Without it, cards say the code was not checked.                                                                |
| `PUBLIC_BASE_URL`                           | Optional | The address printed into QR codes.                                                                                                     |

A local server that uses the hosted database but has no `SIGNING_KEY_PEM`
refuses to issue cards, because the live site would reject them.

## Deploy

1. Run `supabase/schema.sql` in the Supabase SQL editor. It is safe to run
   again, and an existing database needs it rerun to gain the `requests` table.
2. Add the settings above to the Vercel project. The server will not start on
   Vercel if a required one is missing.
3. Deploy:

```powershell
npx vercel@latest deploy --prod
```

4. Check the result:

```powershell
npm run smoke -- https://your-site
```

If a check fails, return to the previous release:

```powershell
npx vercel@latest rollback
```

5. Create accounts with `npm run add-member` while `.env` holds the hosted
   database settings.

## Checks before changing anything

```powershell
npm run typecheck
```

```powershell
npm test
```

The tests include a full run of the server against a temporary folder with
videos made by ffmpeg.

`npm run voice` records any spoken step or instruction that is missing or whose
text changed, using ElevenLabs. The clips are saved in `web/public/voice` and
committed; a step whose text no longer matches its clip shows no play button.

`npm run tamper -- <card id>` edits a stored card without re-signing it, to show
that the card page detects the change. Against the hosted database it needs
`--live`.

## Commit messages

Commits start with one of nine types: `whack` (feature), `unbreak` (bug fix),
`polish` (UI), `brainwave` (AI/ML), `experiment`, `blueprint` (architecture or
refactor), `scribble` (docs), `tune` (performance) or `checkpoint` (tests). For
example, `unbreak: keep the delete link after sign-out`.

Install the git hooks once in each clone. They suggest the type and message from
your staged changes:

```powershell
npm run hooks
```

`npm run commit:preview` shows the suggestion without committing. If
`ANTHROPIC_API_KEY` is set in your shell, the staged diff is sent to Claude to
refine the suggestion; set `WHACK_LLM=0` to stop that.

`npm run readme` refreshes the generated sections of this file, between the
`whack` markers. A GitHub workflow does the same after each push to `main` or a
`phase-` branch. The tool is a copy of whackiest-kit in `.whackiest/`.

## Protections in place

- Passwords are hashed with scrypt. Ten wrong tries lock an account for 15
  minutes.
- Sign-in cookies are signed, HTTP-only and expire after 12 hours.
- Every change to a stored record is applied to its latest copy, so two requests
  cannot overwrite each other or sign one review twice.
- Uploaded files are read only as the video type they claim to be, and ffmpeg
  may open nothing but that file.
- Photos and videos are private. Links to them expire after ten minutes.
- Photos from sessions that were never finished are removed a day later, when
  the same organisation opens a new session.
- Pages send a content security policy and ask search engines not to index them.

## Known limits

- The face model cannot reliably tell similar-looking people apart. Its score is
  advice; the assessor decides.
- Automatic face blurring misses covered and cut-off faces. The assessor has to
  check every card photo.
- An assessor who works with an impostor can still sign. The photo and video
  stay on record for an audit.
- A live recording shows the take was made during the session. It cannot show
  that nothing was staged in front of the camera.
- Withdrawing a card hides its photos and video but keeps them stored. Only the
  worker's delete link removes them.
- The signing assessor can also open the delete link, since they hand it over.
- A worker can delete only a signed card. The video and photo of a test that was
  never signed stay stored.
- Another worker's record that was flagged for reusing the same video still
  names the deleted worker.
- The Hindi text has not yet been checked by a native-speaking assessor. The
  screens say so.
- Two of the three tasks are drafts.
- Job reports come only from the employer who asked for the test. They are that
  employer's opinion and are not verified.
- The phone or laptop speaker can be picked up in the recording.
- Anyone who knows an assessor's email can lock that account for 15 minutes by
  guessing wrongly.
- There is no linter. Type checking rejects unused code.

<!-- whack:start:stack -->
## Tech stack

| Layer | Technologies |
| --- | --- |
| Languages | TypeScript and JavaScript |
| Frontend | React |
| Backend | Express |
| Data | Supabase |
| AI services | ElevenLabs, Google Gemini API |
| Tooling | Vite, Zod, TypeScript, QR codes |
| Infrastructure & deploy | GitHub Actions, Vercel |
<!-- whack:end:stack -->

<!-- whack:start:structure -->
## Project structure

```text
hunarpass/
├── .github/   # GitHub workflows and templates
│   └── workflows/
├── api/   # API handlers
│   └── index.js
├── docs/   # documentation
│   ├── HUNAR.md
│   └── MASTER_PLAN.md
├── hunargo/
│   ├── .gitignore
│   ├── catalog/
│   ├── docs/
│   ├── package.json
│   ├── README.md
│   └── … 4 more
├── rubrics/   # scoring rubrics
│   ├── brick-course.json
│   ├── pipe-joint.json
│   └── wire-joint.json
├── scripts/   # helper scripts
│   ├── add-member.ts
│   ├── copy-models.ts
│   ├── hunar-config.ts
│   ├── hunar-seed.ts
│   ├── hunar-smoke.ts
│   └── … 4 more
├── server/   # backend server code
│   ├── api.test.ts
│   ├── app.ts
│   ├── assets.ts
│   ├── backend.ts
│   ├── config.test.ts
│   └── … 17 more
├── supabase/
│   └── schema.sql
├── web/   # web frontend
│   ├── index.html
│   ├── public/
│   ├── src/
│   ├── tsconfig.json
│   └── vite.config.ts
├── package.json   # dependencies and scripts
└── tsconfig.json
```
<!-- whack:end:structure -->

..
