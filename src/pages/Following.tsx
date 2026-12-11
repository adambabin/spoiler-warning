import { useState } from 'react';
import { Link } from 'react-router-dom';
import { StarIcon } from '../components/Icons';
import { isStarred, useEvents, useLeagues, useStars, useTeamSearch, useTeams, useToggleStar } from '../lib/api';
import { useUserId } from '../lib/session';
import type { Star } from '../lib/types';

export default function Following() {
  const userId = useUserId();
  const stars = useStars();
  const leagues = useLeagues();
  const events = useEvents();
  const toggle = useToggleStar(userId);
  const [q, setQ] = useState('');
  const search = useTeamSearch(q);
  const teamIds = (stars.data ?? []).filter((s) => s.kind === 'team').map((s) => s.target_id);
  const teams = useTeams(teamIds);
  const leagueName = (id: string) => leagues.data?.find((l) => l.id === id)?.short_name ?? '';

  const StarBtn = ({ kind, id, name }: { kind: Star['kind']; id: string; name: string }) => {
    const on = isStarred(stars.data, kind, id);
    return (
      <button className={`icon-btn star${on ? ' on' : ''}`} aria-pressed={on}
        aria-label={`${on ? 'Unfollow' : 'Follow'} ${name}`}
        onClick={() => toggle.mutate({ kind, target_id: id, on: !on })}>
        <StarIcon filled={on} />
      </button>
    );
  };

  return (
    <>
      <h1>Following</h1>
      <p className="muted">Starred games show first, and you’ll get an alert when a friend finishes one.</p>

      <section className="card pad">
        <h2>Teams</h2>
        <input type="search" placeholder="Search teams" aria-label="Search teams" value={q} onChange={(e) => setQ(e.target.value)} />
        {q.trim().length >= 2 && (
          <ul className="rows">
            {search.data?.length === 0 && <li className="muted">No teams found.</li>}
            {search.data?.map((t) => (
              <li key={t.id}>
                <Link to={`/team/${encodeURIComponent(t.id)}`} className="row grow">
                  {t.logo_url && <img src={t.logo_url} alt="" width="24" height="24" loading="lazy" />}
                  <span>{t.name}</span>
                  <span className="muted small">{leagueName(t.league_id)}</span>
                </Link>
                <StarBtn kind="team" id={t.id} name={t.name} />
              </li>
            ))}
          </ul>
        )}
        {teamIds.length > 0 && q.trim().length < 2 && (
          <ul className="rows">
            {(teams.data ?? []).map((t) => (
              <li key={t.id}>
                <Link to={`/team/${encodeURIComponent(t.id)}`} className="row grow">
                  {t.logo_url && <img src={t.logo_url} alt="" width="24" height="24" loading="lazy" />}
                  <span>{t.name}</span>
                </Link>
                <StarBtn kind="team" id={t.id} name={t.name} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card pad">
        <h2>Leagues</h2>
        <ul className="rows">
          {leagues.data?.map((l) => (
            <li key={l.id}><span className="grow">{l.name}</span><StarBtn kind="league" id={l.id} name={l.name} /></li>
          ))}
        </ul>
      </section>

      {(events.data?.length ?? 0) > 0 && (
        <section className="card pad">
          <h2>Playoffs and tournaments</h2>
          <ul className="rows">
            {events.data?.map((e) => (
              <li key={e.id}>
                <Link to={`/event/${encodeURIComponent(e.id)}`} className="grow">{e.name} <span className="muted small">{e.season}</span></Link>
                <StarBtn kind="event" id={e.id} name={e.name} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
