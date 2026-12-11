# Spoiler Warning — build plan

A site (later a mobile app) where you tell friends and family how you're watching a game —
live, recorded for later, or not at all — and mark when you've finished it, so they know
when it's safe to text you. The app follows real schedules but never shows you a result.

## Decisions made

| Area | Choice |
|---|---|
| Hosting | Static site on GitHub Pages |
| Frontend | React + Vite + TypeScript, installable PWA (wrap with Capacitor for app stores later) |
| Backend | Supabase: Postgres, auth, realtime, scheduled Edge Functions |
| Sports data | ESPN's public (unofficial) scoreboard feed, fetched server-side only |
| Leagues in v1 | NFL, NBA, NHL, MLB, college football, college basketball, soccer (Premier League, MLS, Champions League, World Cup/internationals) |
| Sign-in | Google + emailed magic link. Texted code by phone once an SMS provider is connected; existing accounts can add a number |
| Friends | Mutual friends via invite link; friends see all your statuses |
| Alerts | In-app only for v1 (live feed + badge). Web push and email later |
| Spoiler level | Strict for everyone by default |
| Live watchers | Automatically marked finished when the game ends (undoable) |
| Starring | Follow only: starred games surface first and trigger alerts; no default status |

## How it works

### Watch status

Per user, per game:

- **Intent** (set any time before, during or after): `live`, `later` (recorded / will catch up),
  `skip` (not watching, spoil me freely), or unset.
- **Finished**: a timestamp. Set by tapping "I've seen it", or automatically for `live` when
  the game goes final. `skip` counts as safe-to-text immediately.

What a friend sees for a game: *watching live*, *watching later — don't spoil*,
*finished — safe to text*, *doesn't care*, or nothing set.

### Spoiler protection

This is the core of the product, so it is enforced in the data layer, not just hidden in the UI.

1. **Browsers never talk to ESPN.** A Supabase Edge Function fetches the feed and stores only
   teams, start time, venue/broadcast and a coarse state. Scores, records, standings, headlines
   and odds are dropped before anything is saved.
2. **Game state is private.** The table clients can read holds matchup and scheduled time only.
   Live/final state sits in a server-only table used for auto-finish. A client can read a game's
   state only after that user has finished it or marked it `skip`.
3. **Schedule changes are shown** (postponed, new start time) since they aren't results.
4. **Friend activity is coarse.** "Finished" is shown without an exact time, so the length of a
   game (overtime, extra innings) isn't given away.
5. **Playoffs and tournaments** follow the rules in the next section. Team records and series
   scores are never stored.

**Guiding principle:** be conservative. If a piece of information could possibly give away the
outcome of a game or a future game, it stays hidden until the viewer has finished the games it
depends on, enough time has passed, or they explicitly ask for it after a clear warning.

### Playoffs and tournaments

**Series (NBA, NHL, MLB, MLS best-of rounds)**

- Every possible game of a series is always listed, including "if necessary" games, and they
  all look the same. A series that ends in four still shows games 5–7, so its length is never
  given away. The feed drops unneeded games once a series ends; the sync keeps them in the
  public list and records the cancellation privately.
- You can set a status on an unneeded game like any other. The app doesn't tell you it wasn't
  played until the hold window below has passed.
- Next-round games are held back. They appear for you once either:
  - you have finished (or marked "not watching") every game of the series that feed into
    them, or
  - 3 days have passed since the last possible game of those series (the scheduled Game 7).
- The same 3-day window applies to the final series: its unneeded games stay listed until
  3 days after the scheduled last game, then are quietly removed.
- Until a next-round game appears for you, it produces no alerts and doesn't show under a
  starred team or in a friend's status list, because any of those would reveal who advanced.

**Single-game rounds (NFL playoffs, College Football Playoff, March Madness, World Cup and
other cup knockouts)**

- The current round is shown normally. Upcoming rounds whose matchups depend on unplayed or
  unfinished games are not shown in your lists, starred teams or alerts.
- You can still get to them by searching or by opening the bracket's next round, but only
  through a clear interstitial: "This shows who advanced from <round>. Continue?"
- A next-round game appears normally once you've finished the games that feed into it, or once
  its own round is the current one being played.

**Everywhere**

- Search results and team pages obey the same rules: a team's page lists only games already
  visible to you, with one neutral line ("Later games may be hidden") shown for every team in a
  playoff, whether or not it advanced.

Known limits: a friend who taps through a warning can see more than you; their status on a
held-back game stays hidden from you. Auto-finish tells friends a live game has ended, which is
not a result but is information. If a next-round game starts before the 3-day window ends,
people who are behind won't see it listed until they catch up or search for it.

### Stars and alerts

You can star a game, a team, or an event (playoffs, a tournament, a league). When a friend
finishes a game that you have starred directly or through its team/event, you get an in-app
alert, delivered live while the site is open and waiting in a feed otherwise.

### Friends

Share an invite link; when the other person signs in and accepts, you're mutual friends. The
Friends screen lists each friend with their status on current and recent games; each game
screen lists your friends' statuses for that game.

## Architecture

```
GitHub Pages (React PWA) ──► Supabase Auth (Google, magic link)
        │                ──► Postgres via row-level security
        │                ◄── Realtime (friend statuses, alerts)
        │
Supabase cron ──► Edge Function "sync" ──► ESPN feed
                    ├─ daily: schedules, teams, events
                    └─ every minute while games are on: state → private table,
                       auto-finish live watchers, create alerts
```

### Data model

- `profiles` — display name, avatar
- `invites`, `friendships` — invite codes; accepted mutual pairs
- `leagues`, `teams`, `events` — reference data from the feed
- `games` — public and spoiler-safe: league, teams, scheduled start, event, round, series,
  feeder games, reveal-after time
- `game_state` — private: scheduled / live / final / postponed, ended-at
- `watch_status` — user, game, intent, finished-at
- `stars` — user + target (game, team, event or league)
- `alerts` — recipient, friend, game, read flag

Row-level security: your statuses are readable by you and accepted friends only; stars and
alerts by you only; `game_state` by no client directly (exposed through a function that checks
you've finished the game).

## Milestones

1. **Skeleton and deploy** — Vite app, routing that works on Pages, GitHub Actions deploy,
   PWA manifest, basic design system.
2. **Accounts** — Supabase project, schema and security policies, Google + magic-link sign-in,
   profile setup.
3. **Games** — sync function for NFL first, then the other leagues; browse by day, league and
   team; search for teams.
4. **Statuses** — set intent, mark finished, undo; auto-finish for live watchers.
5. **Friends** — invite links, friends list, per-game friend statuses, live updates.
6. **Stars and alerts** — star games/teams/events, alert feed with live delivery.
7. **Spoiler hardening** — playoff hold-back rules and warnings, policy tests that prove no score or state can
   reach an unfinished viewer, end-to-end tests of the main flows.

Later: web push, email alerts, contact matching, groups, per-user spoiler
level, Capacitor builds for iOS/Android, a paid licensed data source if this goes public.

## What I need from you

- A free Supabase project (project URL and anon/public key; both are safe to ship in the site).
- A Google OAuth client ID for sign-in (created in Google Cloud console, pasted into Supabase).
- GitHub Pages enabled for this repo with "GitHub Actions" as the source.
- For me to test from this cloud session: network access to `site.api.espn.com` and your
  `<project>.supabase.co` host. Without that I can still build against a local database and
  recorded sample data.

## Defaults I'll assume unless you say otherwise

- App name stays "Spoiler Warning".
- College sports list every game but only Top 25 and starred teams appear by default.
- Statuses and games older than 30 days drop out of lists (kept in the database).
- A finished status can be seen by all friends; there is no per-friend privacy in v1.
- Times shown in each viewer's local time zone.
