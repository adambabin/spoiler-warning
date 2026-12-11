import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFeed, useFriends, useInviteCode, useRemoveFriend } from '../lib/api';
import { siteUrl } from '../lib/supabase';
import { addDays, gameTime, matchup, statusText } from '../lib/format';

export default function Friends() {
  const friends = useFriends();
  const code = useInviteCode();
  const remove = useRemoveFriend();
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const today = addDays(new Date(), 0);
  const feed = useFeed({ from: addDays(today, -2).toISOString(), to: addDays(today, 6).toISOString() });

  const link = code.data ? `${siteUrl()}#/invite/${code.data}` : '';
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Spoiler Warning', text: 'Let’s keep each other spoiler-free.', url: link });
        return;
      } catch { /* fall through to copy */ }
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <h1>Friends</h1>
      <section className="card pad">
        <h2>Invite someone</h2>
        <p className="muted">Anyone who opens your link and signs in becomes your friend. You’ll each see how the other is watching every game.</p>
        <div className="row">
          <input readOnly value={link} aria-label="Your invite link" onFocus={(e) => e.target.select()} />
          <button className="btn primary" onClick={share} disabled={!link}>{copied ? 'Copied' : 'Share link'}</button>
        </div>
      </section>

      {friends.data?.length === 0 && <p className="muted pad empty">No friends yet. Send your link to get started.</p>}

      {friends.data?.map((f) => {
        const rows = (feed.data ?? [])
          .map((g) => ({ g, s: g.friends.find((x) => x.user_id === f.id) }))
          .filter((x) => x.s);
        return (
          <section key={f.id} className="card pad friend">
            <div className="row spread">
              <h2>{f.display_name}</h2>
              {removing === f.id ? (
                <span className="row">
                  <button className="btn" onClick={() => setRemoving(null)}>Cancel</button>
                  <button className="btn danger" onClick={() => remove.mutate(f.id)}>Remove</button>
                </span>
              ) : (
                <button className="btn quiet" onClick={() => setRemoving(f.id)}>Remove</button>
              )}
            </div>
            {rows.length === 0 && <p className="muted">No statuses this week.</p>}
            <ul className="friend-list">
              {rows.map(({ g, s }) => {
                const t = statusText(s!.intent, s!.finished);
                return (
                  <li key={g.id}>
                    <span className={`dot ${t.tone}`} />
                    <span>
                      <strong>{matchup(g)}</strong> <span className="muted">· {gameTime(g, true)}</span>
                      <br />
                      <span className="muted">{t.text}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="muted small">Looking for a team? <Link to="/following">Follow teams and events</Link> to hear when friends finish their games.</p>
    </>
  );
}
