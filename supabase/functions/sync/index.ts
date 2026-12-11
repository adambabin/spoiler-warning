// Edge Function: pulls schedules and game state from ESPN and stores the sanitized result.
//
//   POST /functions/v1/sync?mode=schedule   every few hours: 2 days back, 14 ahead
//   POST /functions/v1/sync?mode=live       every minute: only leagues with a game on
//
// Callers must send the service-role key as a bearer token (the scheduled job does).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { runSync, type LeagueRow } from './core.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

Deno.serve(async (req) => {
  const auth = req.headers.get('authorization') ?? '';
  if (auth !== `Bearer ${serviceKey}`) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  }
  const mode = new URL(req.url).searchParams.get('mode') === 'live' ? 'live' : 'schedule';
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
      const r = await fetch(u, { headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    },
    ingest: async (payload) => {
      const { error } = await db.rpc('ingest_games', { p: payload });
      if (error) throw new Error(error.message);
    },
    log: (m) => logs.push(m),
  });

  return new Response(JSON.stringify({ mode, results, logs }), {
    headers: { 'content-type': 'application/json' },
  });
});
