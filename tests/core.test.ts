import { describe, expect, it } from 'vitest';
import samples from './fixtures/espn-samples.json';
import { easternDay, runSync, syncLeague, type LeagueRow } from '../supabase/functions/sync/core.ts';

const NFL: LeagueRow = { id: 'nfl', sport: 'football', short_name: 'NFL', espn_path: 'football/nfl', espn_params: '' };
const NBA: LeagueRow = { id: 'nba', sport: 'basketball', short_name: 'NBA', espn_path: 'basketball/nba', espn_params: 'limit=200' };

const nflEvents = (samples as { league: string; events: any[] }[]).filter((s) => s.league === 'nfl').flatMap((s) => s.events);

function deps(fetchJson: (url: string) => Promise<any>) {
  const urls: string[] = [];
  const ingested: { games: any[]; windows: any[] }[] = [];
  return {
    urls,
    ingested,
    fetchJson: async (u: string) => { urls.push(u); return fetchJson(u); },
    ingest: async (p: { games: any[]; windows: any[] }) => { ingested.push(p); },
  };
}

describe('which days are fetched', () => {
  it('uses the US Eastern calendar day', () => {
    // 03:00 UTC on Jan 2 is still the evening of Jan 1 in New York.
    const now = new Date('2026-01-02T03:00:00Z');
    expect(easternDay(0, now)).toBe('20260101');
    expect(easternDay(1, now)).toBe('20260102');
    expect(easternDay(-1, now)).toBe('20251231');
  });

  it('schedule mode covers two days back to fourteen ahead, one request per day', async () => {
    const d = deps(async () => ({ events: [] }));
    await runSync('schedule', [NFL], [], d, new Date('2026-01-10T17:00:00Z'));
    const days = d.urls.map((u) => /dates=(\d{8})(?!\d|-)/.exec(u)?.[1]).sort();
    expect(days).toHaveLength(17);
    expect(days[0]).toBe('20260108');
    expect(days[16]).toBe('20260124');
    for (const u of d.urls) expect(u).toContain('/football/nfl/scoreboard?');
  });

  it('live mode fetches yesterday and today, only for leagues with a game on', async () => {
    const d = deps(async () => ({ events: [] }));
    await runSync('live', [NFL, NBA], ['nba'], d, new Date('2026-01-10T17:00:00Z'));
    expect(d.urls).toHaveLength(2);
    for (const u of d.urls) expect(u).toContain('/basketball/nba/scoreboard?');
    expect(d.urls.some((u) => u.includes('dates=20260109&limit=200'))).toBe(true);
    expect(d.urls.some((u) => u.includes('dates=20260110&limit=200'))).toBe(true);
  });
});

describe('what reaches the database', () => {
  it('sends each game once, with a window covering the days fetched', async () => {
    const d = deps(async () => ({ events: nflEvents }));
    const r = await syncLeague(NFL, ['20260110', '20260111'], d);
    expect(r.failed).toBe(0);
    expect(d.ingested).toHaveLength(1);
    const ids = d.ingested[0].games.map((g) => g.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(d.ingested[0].windows).toEqual([{ league_id: 'nfl', from: '2026-01-10T12:00:00.000Z', to: '2026-01-12T03:00:00.000Z' }]);
  });

  it('reports no window when a day fails, so no game is treated as gone from the schedule', async () => {
    const d = deps(async (u) => {
      if (u.includes('20260111')) throw new Error('HTTP 500');
      return { events: nflEvents };
    });
    const r = await syncLeague(NFL, ['20260110', '20260111'], d);
    expect(r.failed).toBe(1);
    expect(d.ingested[0].games.length).toBeGreaterThan(0);
    expect(d.ingested[0].windows).toEqual([]);
  });

  it('sends nothing at all when every day fails', async () => {
    const d = deps(async () => { throw new Error('HTTP 403'); });
    const r = await syncLeague(NFL, ['20260110'], d);
    expect(r).toEqual({ league: 'nfl', games: 0, failed: 1 });
    expect(d.ingested).toEqual([]);
  });

  it('never passes a score through, whatever the feed contains', async () => {
    const d = deps(async () => ({ events: nflEvents }));
    await syncLeague(NFL, ['20260110'], d);
    expect(JSON.stringify(d.ingested)).not.toMatch(/"(score|winner|linescores|records?|summary)"/i);
  });
});
