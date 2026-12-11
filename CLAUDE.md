# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Spoiler Warning: people mark how they're watching a game (live, later, not watching) and when
they've finished it, so friends know when it's safe to text. The app follows real schedules and
must never reveal a result. `PLAN.md` holds the product rules; read its "Playoffs and tournaments"
section before touching anything that decides what a viewer can see.

**Guiding principle (from the owner):** be conservative with any information that could spoil a
game or a future game's outcome. When unsure whether something leaks a result, hide it.

## Commands

```sh
npm run dev                 # http://localhost:5173/spoiler-warning/
npm run build               # tsc --noEmit, then vite build (this is the type check; there is no linter)
npm test                    # vitest: sanitizer (real ESPN samples), sync core, formatting, GameCard
npx vitest run tests/normalize.test.ts -t "part of a test name"   # one test
npm run db:start            # local Supabase in Docker, all migrations applied (db:stop to end)
npm run test:db             # spoiler-rule tests, supabase/tests/rules.sql (one transaction, rolled back)
npm run test:e2e            # Playwright: production build + local Supabase; e2e/*.spec.ts
npx playwright test spoilers -g "part of a test name"             # one browser test
npm run test:all            # unit, build, db, e2e
npm run test:smoke          # read-only check of the deployed site (SMOKE_URL overrides the address)
npm run sync -- schedule [league ...]    # run the sync locally against the DB in .env.local
npm run sync -- live
```

`test:db` exits non-zero on the first failed assertion. It and `test:e2e` need the local stack
(`db:start`; in a cloud session start the Docker daemon first with `dockerd &`). To run
`rules.sql` elsewhere, set `DB_URL`.

## Testing rules

- Every change ships with a test: unit (`tests/`) for pure logic, `rules.sql` for anything that
  decides what a viewer can see, `e2e/` for behaviour on screen. A bug fix starts with a test that
  fails without the fix.
- `e2e/helpers.ts` has the building blocks (`newUser`, `openAs`, `game`, `ingest`, `befriend`,
  `watchFeed`). Tests make their own users and uniquely named games, so they run in parallel and
  need no cleanup. `e2e/stack.ts` refuses any backend that is not localhost; keep it that way.
- `e2e/contract.spec.ts` whitelists the fields `games_feed()` may return. Extending the list is a
  spoiler decision, not a formality.
- CI (`.github/workflows/ci.yml`) runs everything on each branch push and, via `deploy.yml`,
  before publishing from `main`; `deploy.yml` then smoke-checks the live site. Do not weaken or
  skip a failing check to get a deploy through.

## Architecture

Three parts, and the split between them is what enforces the spoiler rules:

1. **Sync (Supabase Edge Function, Deno)** — `supabase/functions/sync/`
   - `normalize.ts` is a pure sanitizer: ESPN scoreboard JSON in, safe rows out. Scores, result
     text and placeholder teams ("TBD", "Winner of…") are dropped here and never reach the database.
     It has no Deno or Node dependencies, so vitest imports it directly.
   - `core.ts` decides which days to fetch per league (`schedule` = days −2..+14, `live` = −1..0)
     and calls the `ingest_games` RPC. `index.ts` is the Deno wrapper; `scripts/sync.ts` is the
     Node wrapper for local runs. Keep logic in `core.ts`/`normalize.ts` so both wrappers share it.
   - The function is deployed with JWT verification off and authenticates with an `x-sync-secret`
     header. pg_cron calls it every minute (live) and every four hours (schedule).

2. **Database** — `supabase/migrations/` (nearly everything is in `20261210000000_init.sql`)
   - Game state (scheduled/live/final) lives in the `private` schema, which the API does not
     expose. Clients never read `games` directly; they call the `games_feed()` RPC, which returns
     state only for games the viewer has finished or skipped.
   - Playoff hold-back: `private.is_held()`, `private.refresh_event()` and the `reveals` table hide
     later-round games per viewer until 3 days after the last possible game of the feeding series,
     or until the viewer has finished the feeder games. `ingest_games()` keeps every possible
     series game listed ("if necessary") and cancels unneeded ones privately.
   - Alerts and friends' statuses are suppressed on held games (`private.alert_friends()`,
     `watch_status` policy).
   - Round ordering is numeric (5 group, 10 play-in, 20…60, 65 third place, 70 final); the
     sanitizer assigns it and the SQL depends on it.
   - `ingest_games` is callable by `service_role` only; `anon` can call nothing.

3. **Site** — `src/` (React 18, Vite, react-query, HashRouter so GitHub Pages needs no 404 trick)
   - `src/lib/api.ts` is the only place that talks to Supabase; pages go through it.
   - `src/lib/session.tsx` owns auth state. Sign-in is Google's own button
     (`components/GoogleButton.tsx`, ID token + nonce, falls back to redirect OAuth) or an email link.
     Phone sign-in by texted code (`components/PhoneCode.tsx`, `lib/phone.ts`) shows only when the
     project's public auth settings report phone as enabled; the hosted project uses Twilio Verify.
     Phone-only users are asked for a display name once (`pages/NameYourself.tsx`).
     The sign-in page lists phone, email, Google in that order. The You screen's "Ways to sign in"
     (`components/SignInMethods.tsx`) lets one account add all three; connecting Google needs
     "manual linking" enabled in the project's auth settings (it is, on the hosted project).
   - Vite `base` is `/spoiler-warning/`.

## ESPN feed gotchas

- Unofficial API: `site.api.espn.com/apis/site/v2/sports/{path}/scoreboard?dates=YYYYMMDD`.
  Date ranges return 400, so fetch one day at a time.
- Requests without a browser-like `user-agent` get 403 from Supabase's network.
- Soccer `notes` headlines contain results ("… advance 4-3 on penalties"). Use `season.slug` /
  `altGameNote` for soccer round names, never the headline.
- When ESPN adds a new label or shape, add a real sample to `tests/fixtures/espn-samples.json` and
  a test before changing `normalize.ts`.

## Deployment and hosted project

- Pushing to `main` runs `.github/workflows/deploy.yml` (test, build, deploy to GitHub Pages at
  `https://adambabin.github.io/spoiler-warning/`).
- `.env.production` is committed on purpose: project URL, publishable key and Google client ID are
  public values. `.env.local` is gitignored.
- Hosted Supabase project ref: `stdjzzgtzlqwaqzahrja`. The init migration is already applied and
  recorded there, so **schema changes go in a new migration file**, never by editing the init file.
- From a Claude Code cloud session there is no direct database connection. Backend changes were
  applied through the Supabase Management API (`api.supabase.com/v1/projects/{ref}/…`) using a
  credential stored on the `spoiler-warning` cloud environment; the proxy adds the token, so do
  not send an Authorization header. After changing the function, redeploy it; after changing SQL,
  run it on the hosted project and add the migration row.
- Auth emails go through Brevo SMTP with sender name "Spoiler Warning"; templates are set in
  Supabase Auth config, not in this repo.

## Project status

Built and live (December 2026): schema and spoiler rules, ESPN sync for NFL, NBA, NHL, MLB, college
football, men's college basketball, EPL, MLS, Champions League and World Cup; Google and email-link
sign-in; statuses, auto-finish with undo, stars (follow only), invite-link friends, in-app alerts,
playoff hold-back with a deliberate "peek ahead" action.

Verified: unit tests, `rules.sql` and multi-user browser tests (including realtime) locally and in CI; schema, permissions,
sync and cron on the hosted project; Pages deploy; real Google sign-in; branded sign-in email.
Not yet verified: realtime updates on the live site; `rules.sql` against the hosted database;
"if necessary" handling during a real playoff series.

## Backlog

The backlog is the Notion database **Spoiler Warning Backlog**
(https://app.notion.com/p/688f4a15b3ac8244b12d8194510cacd1). Properties: `Name`, `Status`
(User feedback, Backlog, In progress, Pending testing, Closed, Never), `Type` (Feature, Bug, Idea),
`Theme`. When work starts or finishes on an item, update its status there; add new ideas and
loose ends there rather than to files in this repo.

In it as of this writing:

- Security cleanup: delete the Supabase secret key named "claude" and reset the database
  password; rotate the Brevo SMTP key; revoke the Supabase access token once backend changes are done.
- Features: push notifications, friend groups, mobile app via Capacitor.
- Checks: realtime on the live site; "if necessary" games in the first real playoffs; split the
  schedule sync per league if free-tier limits are hit.
