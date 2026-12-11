// Sync logic shared by the Edge Function (Deno) and local scripts/tests (Node).

import { normalizeScoreboard, type GameOut, type League } from './normalize.ts';

export type LeagueRow = League & { espn_path: string; espn_params: string };

export type SyncDeps = {
  fetchJson: (url: string) => Promise<any>;
  ingest: (payload: { games: GameOut[]; windows: Window[] }) => Promise<unknown>;
  log?: (msg: string) => void;
};

type Window = { league_id: string; from: string; to: string };

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';

/** ESPN groups games by US Eastern calendar day. */
export function easternDay(offsetDays: number, now = new Date()): string {
  const d = new Date(now.getTime() + offsetDays * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  return parts.replaceAll('-', '');
}

const dayUtc = (yyyymmdd: string, hour: number) =>
  new Date(
    Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6, 8), hour),
  ).toISOString();

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * Fetches the given Eastern days for one league and hands the sanitized games to the
 * database. If any day fails, no "window" is reported, so nothing is treated as having
 * disappeared from the schedule.
 */
export async function syncLeague(league: LeagueRow, days: string[], deps: SyncDeps) {
  let failed = 0;
  const byId = new Map<string, GameOut>();
  await pool(days, 6, async (day) => {
    const params = [`dates=${day}`, league.espn_params].filter(Boolean).join('&');
    try {
      const body = await deps.fetchJson(`${BASE}/${league.espn_path}/scoreboard?${params}`);
      for (const g of normalizeScoreboard(league, body)) byId.set(g.id, g);
    } catch (err) {
      failed++;
      deps.log?.(`${league.id} ${day}: ${(err as Error).message}`);
    }
  });
  const games = [...byId.values()];
  const sorted = [...days].sort();
  const windows: Window[] =
    failed === 0 && sorted.length
      ? [{
        league_id: league.id,
        from: dayUtc(sorted[0], 12),
        to: new Date(new Date(dayUtc(sorted[sorted.length - 1], 3)).getTime() + 86_400_000).toISOString(),
      }]
      : [];
  if (games.length || windows.length) await deps.ingest({ games, windows });
  return { league: league.id, games: games.length, failed };
}

export async function runSync(
  mode: 'schedule' | 'live',
  leagues: LeagueRow[],
  liveLeagueIds: string[],
  deps: SyncDeps,
  now = new Date(),
) {
  const offsets = mode === 'live' ? [-1, 0] : Array.from({ length: 17 }, (_, i) => i - 2);
  const days = offsets.map((o) => easternDay(o, now));
  const targets = mode === 'live' ? leagues.filter((l) => liveLeagueIds.includes(l.id)) : leagues;
  const results = [];
  for (const league of targets) results.push(await syncLeague(league, days, deps));
  return results;
}
