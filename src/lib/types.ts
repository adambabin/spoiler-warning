export type Intent = 'live' | 'later' | 'skip';

export type Team = {
  id: string;
  name: string;
  short_name: string | null;
  abbrev: string | null;
  logo_url: string | null;
  color: string | null;
};

export type FriendStatus = { user_id: string; name: string; intent: Intent | null; finished: boolean };

/** One row of games_feed(). `state` is null unless you finished or skipped the game. */
export type Game = {
  id: string;
  league_id: string;
  event_id: string | null;
  event_name: string | null;
  title: string | null;
  starts_at: string | null;
  time_tbd: boolean;
  venue: string | null;
  broadcast: string | null;
  schedule_note: 'postponed' | 'canceled' | null;
  round: number | null;
  game_number: number | null;
  series_length: number | null;
  featured: boolean;
  home: Team | null;
  away: Team | null;
  intent: Intent | null;
  finished_at: string | null;
  auto_finished: boolean;
  state: 'scheduled' | 'live' | 'final' | 'cancelled' | null;
  starred: boolean;
  game_starred: boolean;
  friends: FriendStatus[];
};

export type League = { id: string; name: string; short_name: string; sport: string; featured_only: boolean; sort: number };
export type EventRow = { id: string; league_id: string; name: string; season: number };
export type Star = { kind: 'game' | 'team' | 'event' | 'league'; target_id: string };
export type Friend = { id: string; display_name: string };
export type Alert = { id: number; game_id: string; created_at: string; read_at: string | null; friend: { display_name: string } | null };
