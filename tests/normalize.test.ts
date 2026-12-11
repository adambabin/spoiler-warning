import { describe, expect, it } from 'vitest';
import samples from './fixtures/espn-samples.json';
import { normalizeEvent, normalizeTeams, roundFromText, safeTitle, type GameOut } from '../supabase/functions/sync/normalize.ts';

const LEAGUES: Record<string, { id: string; sport: string; short_name: string }> = {
  nfl: { id: 'nfl', sport: 'football', short_name: 'NFL' },
  nba: { id: 'nba', sport: 'basketball', short_name: 'NBA' },
  nhl: { id: 'nhl', sport: 'hockey', short_name: 'NHL' },
  mlb: { id: 'mlb', sport: 'baseball', short_name: 'MLB' },
  cfb: { id: 'cfb', sport: 'football', short_name: 'CFB' },
  mbb: { id: 'mbb', sport: 'basketball', short_name: 'CBB' },
  epl: { id: 'epl', sport: 'soccer', short_name: 'EPL' },
  mls: { id: 'mls', sport: 'soccer', short_name: 'MLS' },
  ucl: { id: 'ucl', sport: 'soccer', short_name: 'UCL' },
  wc: { id: 'wc', sport: 'soccer', short_name: 'World Cup' },
};

type Sample = { file: string; league: string; events: any[] };
const all = (samples as Sample[]).flatMap((s) =>
  s.events.map((e) => ({ file: s.file, raw: e, game: normalizeEvent(LEAGUES[s.league], e)! })),
);
const find = (file: string, i = 0) => all.filter((x) => x.file.endsWith(file))[i].game;

const ALLOWED = new Set(['id', 'league_id', 'event', 'home', 'away', 'title', 'starts_at', 'time_tbd',
  'venue', 'broadcast', 'schedule_note', 'round', 'series_id', 'game_number', 'series_length',
  'featured', 'state', 'series_completed']);

/** Every result-bearing string in the raw event. */
function spoilerStrings(e: any): string[] {
  const out: string[] = [];
  const c = e.competitions[0];
  for (const n of c.notes ?? []) if (/advance|win|lead|tied/i.test(n.headline ?? '')) out.push(n.headline);
  if (c.series?.summary) out.push(c.series.summary);
  for (const t of c.competitors ?? []) for (const r of t.records ?? []) if (r.summary) out.push(`"${r.summary}"`);
  for (const h of c.headlines ?? []) if (h.shortLinkText) out.push(h.shortLinkText);
  if (e.status?.type?.detail && /final|FT|AET|pen|half|qtr|inning|\d:\d\d -/i.test(e.status.type.detail)) out.push(`"${e.status.type.detail}"`);
  return out.filter((s) => s.length > 2);
}

describe('sanitizing', () => {
  it('normalizes every sample', () => {
    expect(all.length).toBeGreaterThan(60);
    for (const x of all) expect(x.game, x.file).toBeTruthy();
  });

  it('emits only whitelisted fields, and no score-like keys anywhere', () => {
    for (const { game } of all) {
      for (const k of Object.keys(game)) expect(ALLOWED.has(k), k).toBe(true);
      const json = JSON.stringify(game);
      expect(json).not.toMatch(/"(score|winner|records?|form|summary|wins|odds|headline|notes|linescores|shootoutScore|aggregateScore)"/);
    }
  });

  it('never copies result text from the feed', () => {
    let checked = 0;
    for (const { raw, game } of all) {
      const json = JSON.stringify(game);
      for (const s of spoilerStrings(raw)) {
        checked++;
        expect(json.includes(s), `${game.id} leaked ${s}`).toBe(false);
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('does not let how a game ended show in its stored state', () => {
    const states = new Set(all.map((x) => x.game.state));
    expect([...states].sort()).toEqual(['final', 'live', 'scheduled']);
    // Extra time and penalties are plain "final".
    expect(find('soccer_fifa.world.json').state).toBe('final');
    expect(find('wc_20260629.json', 1).state).toBe('final');
  });

  it('rejects labels that describe results', () => {
    expect(safeTitle('Paraguay advance 4-3 on penalties')).toBeNull();
    expect(safeTitle('CLT win series 2-0')).toBeNull();
    expect(safeTitle('Series tied 1-1')).toBeNull();
    expect(safeTitle('NY leads series 3-1')).toBeNull();
    expect(safeTitle('East 1st Round - Game 2')).toBe('East 1st Round - Game 2');
    expect(safeTitle('Super Bowl LX')).toBe('Super Bowl LX');
  });
});

describe('teams', () => {
  it('reads home and away', () => {
    const g = find('espn/football_nfl.json');
    expect(g.id).toBe('nfl:401873109');
    expect(g.away?.name).toBe('Minnesota Vikings');
    expect(g.home).toMatchObject({ id: 'nfl:17', abbrev: 'NE', name: 'New England Patriots' });
    expect(g.starts_at).toBe('2026-12-11T01:15:00.000Z');
    expect(g.broadcast).toBe('Prime Video');
    expect(g.round).toBeNull();
    expect(g.event).toBeNull();
  });

  it('treats TBD slots as unknown teams', () => {
    const g = find('r_nfl_st3.json');
    expect(g.home).toBeNull();
    expect(g.away).toBeNull();
    expect(g.time_tbd).toBe(true);
    expect(g.round).toBe(10);
    const q = find('cfb_20270101.json');
    expect([q.home, q.away].filter(Boolean)).toHaveLength(1);
  });

  it('shares soccer clubs across competitions', () => {
    expect(find('espn/soccer_eng.1.json').home?.id).toMatch(/^soccer:/);
    expect(find('ucl_r16.json').home?.id).toMatch(/^soccer:/);
  });
});

describe('rounds and series', () => {
  const rounds = (file: string) => find(file).round;

  it('orders NFL rounds and skips the Pro Bowl', () => {
    expect([1, 2, 3, 5].map((w) => rounds(`nfl_w${w}.json`))).toEqual([10, 40, 60, 70]);
    const pro = find('nfl_w4.json');
    expect(pro.round).toBeNull();
    expect(pro.event).toBeNull();
    expect(find('nfl_w5.json').event?.name).toBe('NFL Playoffs');
  });

  it('orders NBA rounds, with the play-in first', () => {
    expect(rounds('nba_playin.json')).toBe(10);
    expect(rounds('nba_r1.json')).toBe(20);
    expect(rounds('nba_r2.json')).toBe(40);
    expect(rounds('r_nba_po1.json')).toBe(60);
    expect(rounds('r_nba_fin.json')).toBe(70);
  });

  it('builds a series without its score', () => {
    const g = find('r_nba_fin.json');
    expect(g.title).toBe('NBA Finals');
    expect(g.game_number).toBe(4);
    expect(g.series_length).toBe(7);
    expect(g.series_id).toBe('nba:2026:nba-playoffs:r70:nba:18~nba:24');
    expect(g.series_completed).toBe(false);
    // Same series id whichever team is at home.
    const a = find('nba_r1.json', 0);
    expect(a.series_id).toContain(':r20:');
  });

  it('orders MLB and NHL rounds from the competition type', () => {
    expect(['mlb_20261001', 'mlb_20261006', 'mlb_20261014', 'mlb_20261024'].map((f) => rounds(`${f}.json`)))
      .toEqual([20, 40, 60, 70]);
    expect(find('mlb_20261001.json').series_length).toBe(3);
    expect(rounds('nhl_r1.json')).toBe(20);
    expect(rounds('nhl_r2.json')).toBe(40);
  });

  it('separates the College Football Playoff from other bowls', () => {
    expect(rounds('cfb_20261219.json')).toBe(20);
    expect(rounds('cfb_20270101.json')).toBe(50);
    expect(rounds('cfb_20270114.json')).toBe(60);
    expect(rounds('cfb_20270125.json')).toBe(70);
    expect(find('cfb_20261219.json').title).toBe('First Round Game');
    const bowl = find('cfb_20261231.json');
    expect(bowl.round).toBeNull();
    expect(bowl.event).toBeNull();
    expect(bowl.title).toBe('ReliaQuest Bowl');
  });

  it('keeps basketball tournaments apart', () => {
    const ncaa = all.filter((x) => x.game.event?.name === "NCAA Men's Basketball Championship").map((x) => x.game);
    expect(new Set(ncaa.map((g) => g.round))).toEqual(new Set([10, 20, 40, 60, 70]));
    expect(ncaa.every((g) => g.featured)).toBe(true);
    const nit = all.find((x) => x.game.event?.name === 'NIT')!.game;
    expect(nit.event!.id).not.toBe(ncaa[0].event!.id);
    expect(nit.title).toBe('1st Round');
  });

  it('reads soccer rounds from the season slug, never the notes', () => {
    expect(['wc_20260629', 'wc_20260704', 'wc_20260710', 'wc_20260714', 'wc_20260718'].map((f) => rounds(`${f}.json`)))
      .toEqual([30, 40, 50, 60, 65]);
    expect(find('espn/soccer_fifa.world.json').round).toBe(70);
    const pens = find('wc_20260629.json', 1);
    expect(pens.title).toBe('Round of 32');
    expect(find('ucl_r16.json').title).toBe('Round of 16 · 1st Leg');
    expect(find('ucl_r16.json').series_id).toBeNull();
    expect(find('espn/soccer_uefa.champions.json').round).toBe(5);
    expect(find('espn/soccer_eng.1.json').round).toBeNull();
  });

  it('treats MLS best-of-three as a series numbered later by date', () => {
    const g = find('mls_po.json');
    expect(g.round).toBe(20);
    expect(g.series_length).toBe(3);
    expect(g.game_number).toBeNull();
    expect(g.title).toBe('Eastern Conference - Round One');
    expect(find('espn/soccer_usa.1.json').round).toBe(60);
  });

  it('classifies round names', () => {
    expect(roundFromText('eastern-conference-playoffs---final')).toBe(60);
    expect(roundFromText('mls-cup')).toBe(70);
    expect(roundFromText('2026-27-english-premier-league')).toBeNull();
    expect(roundFromText('Final Four')).toBe(60);
    expect(roundFromText('First Four')).toBe(10);
  });
});

describe('edge cases from live data', () => {
  const nba = LEAGUES.nba;
  const mk = (headline: string, home: string, away: string, type = 2) => ({
    id: '1', date: '2026-12-13T01:00Z', season: { year: 2027, type },
    status: { type: { name: 'STATUS_SCHEDULED', state: 'pre', completed: false } },
    competitions: [{ notes: [{ headline }], type: { abbreviation: 'STD' }, competitors: [
      { homeAway: 'home', team: { id: '1', displayName: home } },
      { homeAway: 'away', team: { id: '2', displayName: away } }] }],
  });

  it('treats the NBA Cup knockout as a bracket', () => {
    const semi = normalizeEvent(nba, mk('NBA Cup - Semifinals', 'A Team', 'B Team'))!;
    expect(semi.event?.name).toBe('NBA Cup');
    expect(semi.round).toBe(60);
    expect(semi.title).toBe('Semifinals');
    expect(normalizeEvent(nba, mk('NBA Cup Championship', 'A Team', 'B Team'))!.round).toBe(70);
    expect(normalizeEvent(nba, mk('NHL Global Series', 'A Team', 'B Team'))!.round).toBeNull();
  });

  it('does not store bracket placeholders as teams', () => {
    const g = normalizeEvent(LEAGUES.mls, {
      ...mk('', 'TBD Home', 'Semifinal 1 Winner'), season: { year: 2026, slug: 'mls-cup' },
    })!;
    expect(g.home).toBeNull();
    expect(g.away).toBeNull();
    expect(g.round).toBe(70);
  });
});

describe('college filter', () => {
  it('features only ranked teams in the regular season', () => {
    const reg = all.filter((x) => x.file === 'espn/basketball_mens-college-basketball.json').map((x) => x.game);
    expect(reg.some((g: GameOut) => !g.featured)).toBe(true);
  });
});

describe('team lists', () => {
  const body = {
    sports: [{ leagues: [{ teams: [
      { team: { id: '29', displayName: 'Arizona Diamondbacks', shortDisplayName: 'Diamondbacks', abbreviation: 'ARI',
        color: 'AA182C', logos: [{ href: 'https://a.espncdn.com/i/teamlogos/mlb/500/ari.png' }],
        record: { items: [{ summary: '80-82' }] } } },
      { team: { id: '99', displayName: 'Old Club', isActive: false } },
      { team: { id: '-1', displayName: 'TBD' } },
    ] }] }],
  };

  it('keeps identity fields only, for active teams', () => {
    const teams = normalizeTeams(LEAGUES.mlb, body);
    expect(teams).toEqual([{
      id: 'mlb:29', league_id: 'mlb', name: 'Arizona Diamondbacks', short_name: 'Diamondbacks', abbrev: 'ARI',
      logo_url: 'https://a.espncdn.com/i/teamlogos/mlb/500/ari.png', color: 'aa182c',
    }]);
  });

  it('uses the same team ids as the scoreboard', () => {
    expect(normalizeTeams(LEAGUES.epl, { sports: [{ leagues: [{ teams: [{ team: { id: '359', displayName: 'Arsenal' } }] }] }] })[0].id)
      .toBe('soccer:359');
  });
});
