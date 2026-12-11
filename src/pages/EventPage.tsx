import { useState } from 'react';
import { useParams } from 'react-router-dom';
import GameCard from '../components/GameCard';
import { StarIcon } from '../components/Icons';
import { isStarred, useEvents, useFeed, useRevealNextRound, useStars, useToggleStar } from '../lib/api';
import { useUserId } from '../lib/session';
import type { Game } from '../lib/types';

export default function EventPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const userId = useUserId();
  const event = useEvents().data?.find((e) => e.id === id);
  const feed = useFeed({ event: id });
  const stars = useStars();
  const toggle = useToggleStar(userId);
  const reveal = useRevealNextRound(id);
  const [confirming, setConfirming] = useState(false);
  const on = isStarred(stars.data, 'event', id);

  const rounds = new Map<number, Game[]>();
  for (const g of feed.data ?? []) {
    const r = g.round ?? 0;
    rounds.set(r, [...(rounds.get(r) ?? []), g]);
  }
  const ordered = [...rounds.entries()].sort((a, b) => a[0] - b[0]);
  const latest = ordered.length ? ordered[ordered.length - 1][1][0].title : null;

  return (
    <>
      <div className="page-head">
        <h1>{event?.name ?? 'Event'}</h1>
        <button className={`btn${on ? ' primary' : ''}`} aria-pressed={on}
          onClick={() => toggle.mutate({ kind: 'event', target_id: id, on: !on })}>
          <StarIcon filled={on} /> {on ? 'Following' : 'Follow'}
        </button>
      </div>

      {feed.isLoading && <p className="muted pad">Loading…</p>}
      {ordered.map(([round, games]) => (
        <section key={round}>
          <h2>{games[0].title ?? 'Games'}</h2>
          {games.map((g) => <GameCard key={g.id} game={g} showDate />)}
        </section>
      ))}

      {/* Always offered, whether or not anything is hidden, so it gives nothing away. */}
      <section className="card pad peek">
        <h2>Looking ahead</h2>
        <p className="muted">
          Later rounds stay hidden until you’ve seen the games that decide them, because the matchups show who advanced.
        </p>
        {confirming ? (
          <div className="confirm" role="alertdialog" aria-labelledby="peek-title">
            <p id="peek-title">
              <strong>This may show who advanced{latest ? ` from ${latest}` : ''}.</strong> You can’t undo it. Continue?
            </p>
            <div className="row">
              <button className="btn" onClick={() => setConfirming(false)}>Keep it hidden</button>
              <button className="btn danger" disabled={reveal.isPending}
                onClick={() => reveal.mutate(undefined, { onSuccess: () => setConfirming(false) })}>
                Show the next round
              </button>
            </div>
          </div>
        ) : (
          <button className="btn" onClick={() => setConfirming(true)}>Peek at the next round</button>
        )}
      </section>
    </>
  );
}
