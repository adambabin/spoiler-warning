import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import GameCard from '../components/GameCard';
import { ChevronLeft, ChevronRight } from '../components/Icons';
import { useFeed, useLeagues } from '../lib/api';
import { addDays, dayKey, dayLabel, parseDay, shortDate } from '../lib/format';
import type { Game } from '../lib/types';

export default function Games() {
  const [params, setParams] = useSearchParams();
  const today = new Date();
  const day = params.get('day') ? parseDay(params.get('day')!) : addDays(today, 0);
  const league = params.get('league');
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});

  const leagues = useLeagues();
  const feed = useFeed({ from: day.toISOString(), to: addDays(day, 1).toISOString() });

  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };
  const goto = (d: Date) => set({ day: dayKey(d) === dayKey(today) ? null : dayKey(d) });

  const games = feed.data ?? [];
  const present = useMemo(() => new Set(games.map((g) => g.league_id)), [games]);
  const shown = league ? games.filter((g) => g.league_id === league) : games;
  const starred = shown.filter((g) => g.starred);
  const byLeague = (leagues.data ?? [])
    .map((l) => ({ league: l, games: shown.filter((g) => g.league_id === l.id && !g.starred) }))
    .filter((s) => s.games.length > 0);
  const shortName = (id: string) => leagues.data?.find((l) => l.id === id)?.short_name;

  return (
    <>
      <div className="daybar">
        <button className="icon-btn" aria-label="Previous day" onClick={() => goto(addDays(day, -1))}><ChevronLeft /></button>
        <div className="day">
          <h1>{dayLabel(day, today)}</h1>
          <span className="muted">{shortDate(day)}</span>
        </div>
        <button className="icon-btn" aria-label="Next day" onClick={() => goto(addDays(day, 1))}><ChevronRight /></button>
      </div>
      <div className="daystrip" role="group" aria-label="Pick a day">
        {[-2, -1, 0, 1, 2, 3, 4].map((n) => {
          const d = addDays(today, n);
          return (
            <button key={n} aria-pressed={dayKey(d) === dayKey(day)} onClick={() => goto(d)}>
              <span>{n === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
              <strong>{d.getDate()}</strong>
            </button>
          );
        })}
      </div>

      {present.size > 1 && (
        <div className="chips" role="group" aria-label="Filter by league">
          <button aria-pressed={!league} onClick={() => set({ league: null })}>All</button>
          {(leagues.data ?? []).filter((l) => present.has(l.id)).map((l) => (
            <button key={l.id} aria-pressed={league === l.id} onClick={() => set({ league: league === l.id ? null : l.id })}>
              {l.short_name}
            </button>
          ))}
        </div>
      )}

      {feed.isLoading && <p className="muted pad">Loading games…</p>}
      {feed.error && <p className="error pad" role="alert">Couldn’t load games: {(feed.error as Error).message}</p>}
      {feed.data && shown.length === 0 && <p className="muted pad empty">No games listed for this day.</p>}

      {starred.length > 0 && (
        <section>
          <h2>Starred</h2>
          {starred.map((g) => <GameCard key={g.id} game={g} leagueName={shortName(g.league_id)} />)}
        </section>
      )}

      {byLeague.map(({ league: l, games: list }) => {
        // College: ranked teams by default; the rest are one tap away.
        const all = !l.featured_only || showAll[l.id];
        const visible: Game[] = all ? list : list.filter((g) => g.featured || g.intent || g.finished_at);
        const hidden = list.length - visible.length;
        return (
          <section key={l.id}>
            <h2>{l.name}</h2>
            {visible.map((g) => <GameCard key={g.id} game={g} />)}
            {l.featured_only && (hidden > 0 || showAll[l.id]) && (
              <button className="btn quiet wide" onClick={() => setShowAll((s) => ({ ...s, [l.id]: !s[l.id] }))}>
                {showAll[l.id] ? 'Show ranked teams only' : `Show all ${list.length} games`}
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}
