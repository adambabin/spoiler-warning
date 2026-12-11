import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Game, Intent, Team } from '../lib/types';
import { gameTime, roundLabel, statusText } from '../lib/format';
import { useSetStatus, useToggleStar } from '../lib/api';
import { useUserId } from '../lib/session';
import { CheckIcon, StarIcon } from './Icons';

const INTENTS: { value: Intent; label: string; hint: string }[] = [
  { value: 'live', label: 'Live', hint: "I'm watching it live" },
  { value: 'later', label: 'Later', hint: "I'm watching later — don't spoil it" },
  { value: 'skip', label: 'Not watching', hint: "I'm not watching — spoilers are fine" },
];

export function TeamBadge({ team }: { team: Team | null }) {
  if (!team) return <span className="team"><span className="logo placeholder">?</span><span className="team-name">To be decided</span></span>;
  return <KnownTeam team={team} />;
}

function KnownTeam({ team }: { team: Team }) {
  const [broken, setBroken] = useState(false);
  return (
    <Link to={`/team/${encodeURIComponent(team.id)}`} className="team">
      {team.logo_url && !broken
        ? <img className="logo" src={team.logo_url} alt="" loading="lazy" width="28" height="28" onError={() => setBroken(true)} />
        : <span className="logo placeholder" style={team.color ? { background: `#${team.color}`, color: '#fff' } : undefined}>{(team.abbrev ?? team.name).slice(0, 3)}</span>}
      <span className="team-name">{team.short_name ?? team.name}</span>
    </Link>
  );
}

/** Only shown for games you have finished or waved off; otherwise we say nothing. */
function StateNote({ game }: { game: Game }) {
  if (!game.state) return null;
  const text = { scheduled: 'Not started', live: 'In progress', final: 'Game over', cancelled: 'Not played — the series ended earlier' }[game.state];
  return <span className="pill">{text}</span>;
}

export default function GameCard({ game, showDate = false, leagueName }: { game: Game; showDate?: boolean; leagueName?: string }) {
  const userId = useUserId();
  const setStatus = useSetStatus(userId);
  const toggleStar = useToggleStar(userId);
  const finished = game.finished_at !== null;
  const label = roundLabel(game);

  return (
    <article className={`card game${finished ? ' is-finished' : ''}`} data-game={game.id}>
      <div className="game-meta">
        <span className="meta-text">
          {leagueName && <strong>{leagueName}</strong>}
          {label && (game.event_id
            ? <Link to={`/event/${encodeURIComponent(game.event_id)}`}>{label}</Link>
            : <span>{label}</span>)}
          <span>{gameTime(game, showDate)}</span>
          {game.broadcast && <span>{game.broadcast}</span>}
        </span>
        <button
          className={`icon-btn star${game.game_starred ? ' on' : ''}`}
          aria-pressed={game.game_starred}
          aria-label={game.game_starred ? 'Unstar this game' : 'Star this game'}
          title={game.starred && !game.game_starred ? 'Starred through a team, event or league you follow' : undefined}
          onClick={() => toggleStar.mutate({ kind: 'game', target_id: game.id, on: !game.game_starred })}
        >
          <StarIcon filled={game.starred} />
        </button>
      </div>

      <div className="matchup">
        <TeamBadge team={game.away} />
        <span className="at">at</span>
        <TeamBadge team={game.home} />
      </div>

      <div className="actions">
        <div className="segmented" role="group" aria-label="How are you watching?">
          {INTENTS.map((i) => (
            <button
              key={i.value}
              className={`intent-${i.value}`}
              aria-pressed={game.intent === i.value}
              title={i.hint}
              onClick={() => setStatus.mutate({ game, intent: game.intent === i.value ? null : i.value })}
            >
              {i.label}
            </button>
          ))}
        </div>
        <button
          className={`seen${finished ? ' on' : ''}`}
          aria-pressed={finished}
          onClick={() => setStatus.mutate({ game, finished: !finished })}
        >
          <CheckIcon />
          {finished ? 'Seen it' : "I've seen it"}
        </button>
      </div>

      {(finished || game.state) && (
        <div className="notes">
          {finished && <span className="pill safe">{game.auto_finished ? 'Marked seen when the game ended' : 'Friends know it’s safe to text you'}</span>}
          <StateNote game={game} />
        </div>
      )}

      {game.friends.length > 0 && (
        <ul className="friend-list">
          {game.friends.map((f) => {
            const s = statusText(f.intent, f.finished);
            return (
              <li key={f.user_id}>
                <span className={`dot ${s.tone}`} />
                <strong>{f.name}</strong>
                <span className="muted">{s.text}</span>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
