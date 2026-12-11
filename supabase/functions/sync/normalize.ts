// Turns one ESPN scoreboard event into the spoiler-safe record we store.
//
// Only the fields named here ever leave this module. Scores, records, winners, odds,
// headlines, series summaries and free-text notes are never copied: several of them state
// results outright (soccer notes read "Paraguay advance 4-3 on penalties").
//
// No runtime imports: this file runs in Deno (Edge Function) and in Node (tests).

export type League = { id: string; sport: string; short_name: string };

export type TeamOut = {
  id: string;
  league_id: string;
  name: string;
  short_name: string | null;
  abbrev: string | null;
  logo_url: string | null;
  color: string | null;
};

export type GameOut = {
  id: string;
  league_id: string;
  event: { id: string; name: string; season: number } | null;
  home: TeamOut | null;
  away: TeamOut | null;
  title: string | null;
  starts_at: string | null;
  time_tbd: boolean;
  venue: string | null;
  broadcast: string | null;
  schedule_note: 'postponed' | 'canceled' | null;
  round: number | null;
  series_id: string | null;
  game_number: number | null;
  series_length: number | null;
  featured: boolean;
  // Private on the server; never sent to clients directly.
  state: 'scheduled' | 'live' | 'final';
  series_completed: boolean;
};

const CTYPE_ROUND: Record<string, number> = { RD16: 20, QTR: 40, SEMI: 60, FINAL: 70 };

const US_EVENT: Record<string, string> = {
  nfl: 'NFL Playoffs',
  nba: 'NBA Playoffs',
  nhl: 'Stanley Cup Playoffs',
  mlb: 'MLB Postseason',
};

/** Orders rounds within one bracket. Only relative order matters. */
export function roundFromText(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/group|league.phase/.test(t)) return 5;
  if (/first four|play-?in|wild.?card|knockout.round.playoff|preliminary/.test(t)) return 10;
  if (/3rd.place|third.place/.test(t)) return 65;
  if (/round.of.64|1st round|first round|round.one\b|round 1\b/.test(t)) return 20;
  if (/round.of.32|2nd round|second round/.test(t)) return 30;
  if (/round.of.16|sweet (16|sixteen)|divisional/.test(t)) return 40;
  if (/quarter|elite (8|eight)/.test(t)) return 50;
  if (/semi|final four|conference.{0,20}final|(afc|nfc) championship|(east|west)(ern)? finals?/.test(t)) return 60;
  if (/final|championship|super bowl|world series|mls.cup/.test(t)) return 70;
  return null;
}

/** A label is kept only if it cannot be describing a result. */
export function safeTitle(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.trim();
  if (!t || t.length > 120) return null;
  if (/\b(wins?|won|advances?|leads?|lead|tied|ties|defeats?|beats?|eliminat\w*|clinch\w*|sweeps?|aggregate|penalties|forfeit\w*)\b/i.test(t)) return null;
  if (/\d+\s*-\s*\d+/.test(t)) return null;
  return t;
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function logo(t: any): string | null {
  // Scoreboards give `logo`; the teams list gives `logos` (default first).
  const href = typeof t.logo === 'string' ? t.logo : Array.isArray(t.logos) ? t.logos[0]?.href : null;
  return typeof href === 'string' && href.startsWith('https://') ? href : null;
}

function team(league: League, c: any): TeamOut | null {
  const t = c?.team;
  if (!t || !t.id || Number(t.id) <= 0 || !t.displayName) return null;
  // Bracket placeholders ("TBD Away", "Semifinal 1 Winner") are not teams.
  if (/\b(tbd|tba|winner|loser|to be determined)\b/i.test(String(t.displayName))) return null;
  const prefix = league.sport === 'soccer' ? 'soccer' : league.id;
  return {
    id: `${prefix}:${t.id}`,
    league_id: league.id,
    name: String(t.displayName),
    short_name: t.shortDisplayName ? String(t.shortDisplayName) : null,
    abbrev: t.abbreviation ? String(t.abbreviation) : null,
    logo_url: logo(t),
    color: typeof t.color === 'string' && /^[0-9a-f]{6}$/i.test(t.color) ? t.color.toLowerCase() : null,
  };
}

function broadcast(comp: any): string | null {
  const list: any[] = Array.isArray(comp.broadcasts) ? comp.broadcasts : [];
  const national = list.filter((b) => b?.market === 'national').flatMap((b) => b.names ?? []);
  const names = (national.length ? national : list.flatMap((b) => b?.names ?? [])).slice(0, 2);
  return names.length ? names.join(', ') : null;
}

function ranked(c: any): boolean {
  const r = c?.curatedRank?.current;
  return typeof r === 'number' && r >= 1 && r <= 25;
}

export function normalizeEvent(league: League, e: any): GameOut | null {
  const comp = e?.competitions?.[0];
  if (!e?.id || !comp) return null;

  const competitors: any[] = comp.competitors ?? [];
  const homeC = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
  const awayC = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
  const home = team(league, homeC);
  const away = team(league, awayC);

  const started = e.date ? new Date(e.date) : null;
  const starts_at = started && !isNaN(started.getTime()) ? started.toISOString() : null;

  const st = e.status?.type ?? {};
  const name = String(st.name ?? '');
  let schedule_note: GameOut['schedule_note'] = null;
  if (/POSTPONED/.test(name)) schedule_note = 'postponed';
  else if (/CANCEL|ABANDON/.test(name)) schedule_note = 'canceled';
  let state: GameOut['state'] = 'scheduled';
  if (!schedule_note) {
    if (st.state === 'in') state = 'live';
    else if (st.state === 'post' && st.completed) state = 'final';
  }

  const season = e.season ?? {};
  const year = Number(season.year) || new Date(starts_at ?? Date.now()).getUTCFullYear();
  const headline: string | null =
    (comp.notes ?? []).find((n: any) => typeof n?.headline === 'string')?.headline ?? null;

  let event: GameOut['event'] = null;
  let round: number | null = null;
  let title: string | null = null;
  let game_number: number | null = null;
  let series_length: number | null = null;
  let series_completed = false;
  let unnumbered_series = false;

  if (league.sport === 'soccer') {
    round = roundFromText(season.slug);
    const alt = typeof comp.altGameNote === 'string' ? comp.altGameNote : '';
    const label = safeTitle(alt.includes(', ') ? alt.slice(alt.indexOf(', ') + 2) : null);
    const leg = safeTitle(comp.leg?.displayValue);
    if (round !== null) {
      title = [label, leg].filter(Boolean).join(' · ') || null;
      event = { id: `${league.id}:${year}`, name: `${league.short_name} ${year}`, season: year };
      const total = Number(comp.series?.totalCompetitions);
      if (total >= 3) {
        series_length = total;
        unnumbered_series = true;
      }
    }
  } else {
    const ctype = comp.type?.abbreviation;
    const safe = safeTitle(headline);
    // In-season knockouts (the NBA Cup) are brackets too.
    const cup = league.id === 'nba' && season.type === 2 && !!safe && /^NBA Cup\b/.test(safe);
    const postseason = season.type === 3 || season.type === 5 || cup;
    if (postseason && ctype !== 'ALLSTAR') {
      let eventName: string | null = US_EVENT[league.id] ?? null;
      let label = safe;
      if (cup) {
        eventName = 'NBA Cup';
        label = safe!.replace(/^NBA Cup\s*(-\s*)?/, '') || safe;
      } else if (league.id === 'cfb') {
        eventName = safe?.startsWith('College Football Playoff') ? 'College Football Playoff' : null;
        if (eventName) label = safe!.slice(eventName.length).trim() || safe;
      } else if (league.id === 'mbb') {
        const i = safe ? safe.indexOf(' - ') : -1;
        eventName = safe && i > 0 ? safe.slice(0, i) : null;
        if (safe && i > 0) label = safe.slice(i + 3);
      }
      if (eventName) {
        round = season.type === 5 ? 10 : ((cup ? undefined : CTYPE_ROUND[ctype]) ?? roundFromText(label));
        if (round !== null) {
          event = { id: `${league.id}:${year}:${slugify(eventName)}`, name: eventName, season: year };
        }
      }
      const m = label ? /\s+-\s+Game (\d+)\s*$/.exec(label) : null;
      if (m && label) {
        game_number = Number(m[1]);
        label = label.slice(0, m.index);
      }
      title = label;
      const s = comp.series;
      if (event && s?.type === 'playoff' && Number(s.totalCompetitions) > 1) {
        series_length = Number(s.totalCompetitions);
        series_completed = s.completed === true;
      }
    } else {
      // Regular season: keep a label only for named games ("Army-Navy Game").
      title = safe;
    }
  }

  let series_id: string | null = null;
  if (event && round !== null && series_length && home && away) {
    series_id = `${event.id}:r${round}:${[home.id, away.id].sort().join('~')}`;
    if (unnumbered_series) game_number = null;
  } else {
    series_length = null;
    game_number = null;
    series_completed = false;
  }

  const college = league.id === 'cfb' || league.id === 'mbb';
  const featured = !college || ranked(homeC) || ranked(awayC) || event !== null;

  return {
    id: `${league.id}:${e.id}`,
    league_id: league.id,
    event,
    home,
    away,
    title,
    starts_at,
    time_tbd: comp.timeValid === false,
    venue: typeof comp.venue?.fullName === 'string' ? comp.venue.fullName : null,
    broadcast: broadcast(comp),
    schedule_note,
    round,
    series_id,
    game_number,
    series_length,
    featured,
    state,
    series_completed,
  };
}

export function normalizeScoreboard(league: League, body: any): GameOut[] {
  const out: GameOut[] = [];
  for (const e of body?.events ?? []) {
    const g = normalizeEvent(league, e);
    if (g) out.push(g);
  }
  return out;
}

/**
 * Reads a league's full team list (`/teams`), so teams can be found and starred in the
 * off-season. Only the identity fields of TeamOut are kept: never records or standings.
 */
export function normalizeTeams(league: League, body: any): TeamOut[] {
  const out = new Map<string, TeamOut>();
  for (const s of body?.sports ?? []) {
    for (const l of s?.leagues ?? []) {
      for (const entry of l?.teams ?? []) {
        if (entry?.team?.isActive === false) continue;
        const t = team(league, entry);
        if (t) out.set(t.id, t);
      }
    }
  }
  return [...out.values()];
}
