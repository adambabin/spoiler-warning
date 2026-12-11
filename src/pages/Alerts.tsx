import { useEffect } from 'react';
import { useAlerts, useFeed, useMarkAlertsRead } from '../lib/api';
import { gameTime, matchup } from '../lib/format';

export default function Alerts() {
  const alerts = useAlerts();
  const markRead = useMarkAlertsRead();
  const ids = [...new Set((alerts.data ?? []).map((a) => a.game_id))];
  const games = useFeed({ ids }, ids.length > 0);
  const unread = alerts.data?.some((a) => !a.read_at);

  // Opening the page is reading it; keep the "new" marks on screen for this visit.
  useEffect(() => {
    if (unread) {
      const t = setTimeout(() => markRead.mutate(), 2500);
      return () => clearTimeout(t);
    }
  }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <h1>Alerts</h1>
      {alerts.data?.length === 0 && (
        <p className="muted pad empty">Nothing yet. Star a game, team or event and you’ll hear when a friend finishes it.</p>
      )}
      <ul className="rows card">
        {alerts.data?.map((a) => {
          const g = games.data?.find((x) => x.id === a.game_id);
          return (
            <li key={a.id} className={a.read_at ? '' : 'unread'}>
              <span className="dot safe" />
              <span className="grow">
                <strong>{a.friend?.display_name ?? 'A friend'}</strong> has seen{' '}
                <strong>{g ? matchup(g) : 'a game you starred'}</strong>
                <br />
                <span className="muted small">
                  {g ? `${gameTime(g, true)} · ` : ''}safe to text
                </span>
              </span>
              {!a.read_at && <span className="pill warn">New</span>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
