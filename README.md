# HunarPass

A record of one practical skill test. A worker does a task on camera, a named assessor reviews it, and the result is a signed card that anyone can check by scanning a QR code.

The card says what a witness saw on one day. It is not a licence.

## What happens in a test

1. A signed-in assessor opens a session and records which photo ID they checked.
2. The assessor takes the worker's photo on their own phone.
3. The worker records the task in one take, holding up and speaking a four-digit code. Partway through, the app shows a random instruction to perform.
4. The server receives the video in two-second pieces as it is recorded, checks the spoken code, and compares the frames with earlier videos.
5. The assessor marks each step, says whether the person in the video is the person in the photo, checks that faces are blurred on the card photos, and signs.
6. The card is signed with Ed25519. The issuing organisation can withdraw it.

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

Open http://localhost:8787. The account password is printed once by `add-member`. The face models are copied from the installed package during the build, so the browser downloads nothing from other sites.

With no `.env` file everything is stored in the `.data` folder. For two-process development, run `npm run dev` and `npm run dev:web`.

## Settings

Put these in a file named `.env` in this folder, one `NAME=value` per line. Never commit it.

| Name | Needed | What it is |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Hosted | Database and file storage. Set both or neither. |
| `SIGNING_KEY_PEM` | Hosted | Ed25519 private key that signs cards. Changing it makes every earlier card fail its check. |
| `AUTH_SECRET` | Hosted | A long random string that signs sign-in cookies. |
| `ELEVENLABS_API_KEY` | Optional | Checks the spoken code. Without it, cards say the code was not checked. |
| `PUBLIC_BASE_URL` | Optional | The address printed into QR codes. |

A local server that uses the hosted database but has no `SIGNING_KEY_PEM` refuses to issue cards, because the live site would reject them.

## Deploy

1. Run `supabase/schema.sql` once in the Supabase SQL editor.
2. Add the settings above to the Vercel project. The server will not start on Vercel if a required one is missing.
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

5. Create accounts with `npm run add-member` while `.env` holds the hosted database settings.

## Checks before changing anything

```powershell
npm run typecheck
```

```powershell
npm test
```

The tests include a full run of the server against a temporary folder with videos made by ffmpeg.

`npm run tamper -- <card id>` edits a stored card without re-signing it, to show that the card page detects the change. Against the hosted database it needs `--live`.

## Protections in place

- Passwords are hashed with scrypt. Ten wrong tries lock an account for 15 minutes.
- Sign-in cookies are signed, HTTP-only and expire after 12 hours.
- Every change to a stored record is applied to its latest copy, so two requests cannot overwrite each other or sign one review twice.
- Uploaded files are read only as the video type they claim to be, and ffmpeg may open nothing but that file.
- Photos and videos are private. Links to them expire after ten minutes.
- Photos from sessions that were never finished are removed a day later, when the same organisation opens a new session.
- Pages send a content security policy and ask search engines not to index them.

## Known limits

- The face model cannot reliably tell similar-looking people apart. Its score is advice; the assessor decides.
- Automatic face blurring misses covered and cut-off faces. The assessor has to check every card photo.
- An assessor who works with an impostor can still sign. The photo and video stay on record for an audit.
- A live recording shows the take was made during the session. It cannot show that nothing was staged in front of the camera.
- Workers cannot yet delete their own data. Withdrawing a card hides its photos and video but keeps them stored.
- Anyone who knows an assessor's email can lock that account for 15 minutes by guessing wrongly.
- There is one task so far: joining two wires.
- There is no linter. Type checking rejects unused code.
