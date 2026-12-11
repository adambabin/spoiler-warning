// Runs the same sync as the Edge Function from your machine. Useful for the first
// import and for local development.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run sync -- schedule
//   ... npm run sync -- live
//   ... npm run sync -- teams                   (every league's full team list)
//   ... npm run sync -- schedule nfl,nba        (only some leagues)

import { createClient } from '@supabase/supabase-js';
import { runSync, type LeagueRow } from '../supabase/functions/sync/core.ts';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const arg = process.argv[2];
const mode = arg === 'live' || arg === 'teams' ? arg : 'schedule';
const only = process.argv[3]?.split(',');

const db = createClient(url, key, { auth: { persistSession: false } });
const { data: leagues, error } = await db.from('leagues').select('*').order('sort');
if (error) throw error;
const picked = (leagues as LeagueRow[]).filter((l) => !only || only.includes(l.id));

let live: string[] = [];
if (mode === 'live') {
  const res = await db.rpc('live_leagues');
  if (res.error) throw res.error;
  live = res.data as string[];
}

const results = await runSync(mode, picked, live, {
  fetchJson: async (u) => {
    const r = await fetch(u, { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  },
  ingest: async (payload) => {
    const { error } = await db.rpc('ingest_games', { p: payload });
    if (error) throw new Error(error.message);
  },
  log: (m) => console.warn(m),
});
console.table(results);
