// Edge Function: pulls schedules and game state from ESPN and stores the sanitized result.
//
//   POST /functions/v1/sync?mode=schedule   every few hours: 2 days back, 14 ahead
//   POST /functions/v1/sync?mode=live       every minute: only leagues with a game on
//   POST /functions/v1/sync?mode=teams      every league's full team list (schedule runs do this too)
//
// Callers must send the SYNC_SECRET function secret in an x-sync-secret header (the
// scheduled job does). The function is deployed without gateway JWT checks.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { runSync, type LeagueRow } from './core.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const syncSecret = Deno.env.get('SYNC_SECRET') ?? '';

Deno.serve(async (req) => {
  if (!syncSecret || req.headers.get('x-sync-secret') !== syncSecret) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  }
  const m = new URL(req.url).searchParams.get('mode');
  const mode = m === 'live' || m === 'teams' ? m : 'schedule';
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: leagues, error } = await db.from('leagues').select('*').order('sort');
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });

  let live: string[] = [];
  if (mode === 'live') {
    const res = await db.rpc('live_leagues');
    if (res.error) return new Response(JSON.stringify({ error: res.error.message }), { status: 500 });
    live = (res.data ?? []) as string[];
  }

  const logs: string[] = [];
  const results = await runSync(mode, leagues as LeagueRow[], live, {
    fetchJson: async (u) => {
      // ESPN answers 403 to requests with no recognisable user agent.
      const r = await fetch(u, {
        headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (compatible; SpoilerWarning/0.1)' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    },
    ingest: async (payload) => {
      const { error } = await db.rpc('ingest_games', { p: payload });
      if (error) throw new Error(error.message);
    },
    ingestTeams: async (teams) => {
      const { error } = await db.rpc('ingest_teams', { p: teams });
      if (error) throw new Error(error.message);
    },
    log: (m) => logs.push(m),
  });

  return new Response(JSON.stringify({ mode, results, logs }), {
    headers: { 'content-type': 'application/json' },
  });
});
