# Spoiler Warning

Tell friends and family how you're watching a game — live, later, or not at all — and mark
when you've seen it, so they know when it's safe to text you. The app follows real schedules
and never shows a score. See [PLAN.md](PLAN.md) for the product rules.

- **Site:** React + Vite, deployed to GitHub Pages by `.github/workflows/deploy.yml`
- **Backend:** Supabase (Postgres, auth, realtime, one Edge Function)
- **Data:** ESPN's public scoreboard feed, sanitized server-side

## Setup

The live project is already set up this way; these steps are for a fresh Supabase project.

1. **Database and sync function**
   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push                                  # applies supabase/migrations
   npx supabase secrets set SYNC_SECRET=$(openssl rand -hex 24)
   npx supabase functions deploy sync --no-verify-jwt    # the function checks SYNC_SECRET itself
   ```
2. **Schedule the sync.** Run `supabase/cron.example.sql` in the SQL editor with your project URL
   and the same `SYNC_SECRET`. It polls live games every minute and schedules every four hours.
3. **Sign-in.** In Supabase → Authentication:
   - URL Configuration: Site URL `https://adambabin.github.io/spoiler-warning/`, plus
     `http://localhost:5173/spoiler-warning/**` as a redirect URL.
   - Providers: enable Google (needs an OAuth client ID and secret from Google Cloud).
   - Email sign-in links work out of the box, but Supabase's built-in mailer only sends a few
     emails per hour. Add your own SMTP provider before inviting many people.
   - Turn on "Allow manual linking" (Authentication → Sign In / Providers) so people can
     connect Google to an existing account from the You screen.
   - Phone sign-in (optional): under Providers → Phone, turn it on and connect an SMS provider
     such as Twilio. The site asks Supabase whether this is on, so the "Use a phone number"
     option and the "Add a phone number" card on the You screen appear by themselves; no
     redeploy. Every code sent costs money, so keep the SMS rate limit low and turn on CAPTCHA
     protection (Authentication → Attack Protection) before sharing the site widely.
4. **Site config.** Put the project URL and publishable key in `.env.production`. Both are public
   values; access is enforced by row-level security. Never commit a secret or service-role key.
5. **GitHub Pages.** Repo Settings → Pages → Source: GitHub Actions. Pushes to `main` deploy.

## Development

```sh
npm install
cp .env.example .env.local     # point at your project, or at `npm run db:start`
npm run dev                    # http://localhost:5173/spoiler-warning/
```

## Tests and checks

Every push to a branch runs all of these on GitHub (the **Checks** workflow). A push to `main`
runs them again first, and the site is only published if they pass. After publishing, a last
check opens the live site to confirm it loads.

| Check | What it protects | Run it yourself |
|---|---|---|
| Unit tests | The feed sanitizer never lets a score or result through; the sync asks for the right days and never treats a failed fetch as "game removed"; dates, labels and the game card behave | `npm test` |
| Type check and build | The site and the sync function still compile | `npm run build` |
| Spoiler-rule tests | The database hides game state, later playoff rounds, and friends' statuses and alerts on hidden games | `npm run test:db` |
| Browser tests | The real site against a real local backend: sign-in by email link and by texted code, statuses, auto-finish and undo, invite links, live updates between two people, alerts, playoff hold-back and "peek ahead" | `npm run test:e2e` |
| Live-site check | After a deploy, the published site loads and offers sign-in | `npm run test:smoke` |

`test:db` and `test:e2e` need the local backend, which needs Docker: `npm run db:start` (and
`npm run db:stop` when done). The browser tests create their own users and games, and refuse to
run against anything but that local backend. `npm run test:all` runs everything except the
live-site check.

When you change something:

- **New feature or fix:** add or extend a test for it in the same change. A bug that got through
  gets a test that would have caught it.
- **Anything that decides what a viewer can see:** add a case to `supabase/tests/rules.sql`, and
  to `e2e/` if it shows on screen.
- **A new field in the games feed:** `e2e/contract.spec.ts` lists the approved fields and fails
  until the new one is added there on purpose.
- **A new ESPN label or shape:** add a real sample to `tests/fixtures/espn-samples.json` first.

## Where the spoiler rules live

| Rule | Where |
|---|---|
| Scores and result text never stored | `supabase/functions/sync/normalize.ts` |
| Game state private until you've seen the game | `private.game_state`, `games_feed()` |
| Every possible series game listed; unneeded ones cancelled privately | `ingest_games()` |
| Later rounds held back per viewer | `private.is_held()`, `private.refresh_event()` |
| Alerts and friends' statuses hidden on held games | `private.alert_friends()`, `watch_status` policy |

## Verification status

- Tested locally against Postgres, Supabase's auth server and a REST API with real ESPN data:
  sanitizer tests, spoiler-rule tests and a two-user browser run.
- Confirmed on the hosted project: schema, permissions, the deployed sync function (first import
  and the once-a-minute live poll), the Pages deploy, Google sign-in and the sign-in email.
- Not yet exercised: realtime updates in the browser on the live site.
- Phone sign-in: tested in a browser against a simulated sign-in service (send, wrong code,
  resend, first-time name prompt, adding a number to an existing account). Twilio Verify is
  connected on the hosted project; not yet tried with a real text message.
