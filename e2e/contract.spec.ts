import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import samples from '../tests/fixtures/espn-samples.json' with { type: 'json' };
import { normalizeScoreboard } from '../supabase/functions/sync/normalize.ts';
import { admin, game, ingest, newUser, stack, uid } from './helpers';

// No browser here: these check that the pieces still fit each other.

const SPORTS: Record<string, string> = {
  nfl: 'football', cfb: 'football', nba: 'basketball', mbb: 'basketball', nhl: 'hockey',
  mlb: 'baseball', epl: 'soccer', mls: 'soccer', ucl: 'soccer', wc: 'soccer',
};

test('the database accepts everything the sanitizer produces from real ESPN samples', async () => {
  const { data: leagues } = await admin.from('leagues').select('*');
  let total = 0;
  for (const s of samples as { file: string; league: string; events: any[] }[]) {
    const league = leagues!.find((l) => l.id === s.league) ?? { id: s.league, sport: SPORTS[s.league], short_name: s.league };
    const games = normalizeScoreboard(league, { events: s.events });
    total += games.length;
    const { error } = await admin.rpc('ingest_games', { p: { games, windows: [] } });
    expect(error, `${s.file}: ${error?.message}`).toBeNull();
  }
  expect(total).toBeGreaterThan(40);
});

// Every field the site may receive about a game. Adding one is a decision about spoilers:
// read PLAN.md before extending this list.
const FEED_FIELDS = ['id', 'league_id', 'event_id', 'event_name', 'title', 'starts_at', 'time_tbd', 'venue',
  'broadcast', 'schedule_note', 'round', 'game_number', 'series_length', 'featured', 'home', 'away', 'intent',
  'finished_at', 'auto_finished', 'state', 'starred', 'game_starred', 'friends'].sort();
const TEAM_FIELDS = ['id', 'name', 'short_name', 'abbrev', 'logo_url', 'color'].sort();

test('the games feed carries only the approved fields', async () => {
  const id = `e2e:${uid()}`;
  await ingest(game(id, `Otters ${id}`, `Herons ${id}`, { state: 'final' }));
  const user = await newUser('Ann');
  const client = createClient(stack.url, stack.anonKey, { auth: { persistSession: false } });
  await client.auth.signInWithPassword({ email: user.email, password: user.password });

  const { data, error } = await client.rpc('games_feed', { p_ids: [id] });
  expect(error).toBeNull();
  expect(Object.keys(data[0]).sort()).toEqual(FEED_FIELDS);
  expect(Object.keys(data[0].home).sort()).toEqual(TEAM_FIELDS);
  expect(data[0].state).toBeNull();
});

test('someone who is not signed in gets nothing from the backend', async () => {
  const anon = createClient(stack.url, stack.anonKey, { auth: { persistSession: false } });
  const feed = await anon.rpc('games_feed', { p_from: '2000-01-01', p_to: '2100-01-01' });
  expect(feed.data ?? []).toEqual([]);
  for (const table of ['games', 'teams', 'watch_status', 'profiles', 'alerts', 'friendships']) {
    const res = await anon.from(table).select('*').limit(1);
    expect(res.data ?? [], table).toEqual([]);
  }
  const write = await anon.rpc('ingest_games', { p: { games: [], windows: [] } });
  expect(write.error).not.toBeNull();
});
