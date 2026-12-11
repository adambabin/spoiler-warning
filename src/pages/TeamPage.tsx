import { useParams } from 'react-router-dom';
import GameCard from '../components/GameCard';
import { StarIcon } from '../components/Icons';
import { isStarred, useFeed, useStars, useTeams, useToggleStar } from '../lib/api';
import { useUserId } from '../lib/session';

export default function TeamPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const userId = useUserId();
  const team = useTeams([id]).data?.[0];
  const feed = useFeed({ team: id });
  const stars = useStars();
  const toggle = useToggleStar(userId);
  const on = isStarred(stars.data, 'team', id);

  const now = Date.now() - 6 * 3600_000;
  const games = feed.data ?? [];
  const upcoming = games.filter((g) => !g.starts_at || new Date(g.starts_at).getTime() >= now);
  const earlier = games.filter((g) => g.starts_at && new Date(g.starts_at).getTime() < now).reverse();

  return (
    <>
      <div className="page-head">
        {team?.logo_url && <img src={team.logo_url} alt="" width="44" height="44" />}
        <h1>{team?.name ?? 'Team'}</h1>
        <button className={`btn${on ? ' primary' : ''}`} aria-pressed={on}
          onClick={() => toggle.mutate({ kind: 'team', target_id: id, on: !on })}>
          <StarIcon filled={on} /> {on ? 'Following' : 'Follow'}
        </button>
      </div>
      {/* Shown for every team, so the line itself says nothing about this one. */}
      <p className="notice">Playoff games in later rounds may be hidden until you’ve caught up.</p>

      {feed.isLoading && <p className="muted pad">Loading…</p>}
      <section>
        <h2>Upcoming</h2>
        {upcoming.length === 0 && feed.data && <p className="muted">Nothing scheduled in the next two weeks.</p>}
        {upcoming.map((g) => <GameCard key={g.id} game={g} showDate />)}
      </section>
      {earlier.length > 0 && (
        <section>
          <h2>Earlier</h2>
          {earlier.map((g) => <GameCard key={g.id} game={g} showDate />)}
        </section>
      )}
    </>
  );
}
