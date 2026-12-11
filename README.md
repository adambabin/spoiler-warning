# Spoiler Warning

Tell friends and family how you're watching a game — live, later, or not at all — and mark
when you've seen it, so they know when it's safe to text you. The app follows real schedules
and never shows a score. See [PLAN.md](PLAN.md) for the product rules.

- **Site:** React + Vite, deployed to GitHub Pages by `.github/workflows/deploy.yml`
- **Backend:** Supabase (Postgres, auth, realtime, one Edge Function)
- **Data:** ESPN's public scoreboard feed, sanitized server-side

## Setup

1. **Create a Supabase project**, then from this repo:
   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push                 # applies supabase/migrations
   npx supabase functions deploy sync   # the ESPN sync
   ```
2. **Sign-in.** In Supabase → Authentication:
   - URL Configuration: set Site URL to `https://adambabin.github.io/spoiler-warning/` and add
     `http://localhost:5173/spoiler-warning/` as a redirect URL.
   - Providers: enable Google (needs an OAuth client ID and secret from Google Cloud). Email
     sign-in links work out of the box.
3. **First import and schedule.** Import games once from your machine, then schedule the sync:
   ```sh
   SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run sync -- schedule
   ```
   Then run `supabase/cron.example.sql` in the SQL editor with your values filled in.
4. **GitHub Pages.** In the repo: Settings → Pages → Source: GitHub Actions. Under Settings →
   Secrets and variables → Actions → Variables, add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`. Pushes to `main` deploy.

The anon key is safe to publish: access is controlled by row-level security. The service-role
key is not; it belongs only in the vault secret and your own shell.

## Development

```sh
npm install
cp .env.example .env.local     # point at your project, or at `npx supabase start`
npm run dev                    # http://localhost:5173/spoiler-warning/
npm test                       # feed sanitizer tests, run against real ESPN samples
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rules.sql   # spoiler-rule tests
```

## Where the spoiler rules live

| Rule | Where |
|---|---|
| Scores and result text never stored | `supabase/functions/sync/normalize.ts` |
| Game state private until you've seen the game | `private.game_state`, `games_feed()` |
| Every possible series game listed; unneeded ones cancelled privately | `ingest_games()` |
| Later rounds held back per viewer | `private.is_held()`, `private.refresh_event()` |
| Alerts and friends' statuses hidden on held games | `private.alert_friends()`, `watch_status` policy |

## Not yet verified

Built and tested against a local Postgres, auth server and REST API with real ESPN data. Not
yet run on hosted Supabase: the Edge Function deployment, the scheduled jobs, realtime updates
and Google sign-in.
