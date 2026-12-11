-- Spoiler Warning: schema, security policies and server functions.
--
-- Spoiler rules enforced here (see PLAN.md):
--   * Live/final state lives in the `private` schema, which the API does not expose.
--     A viewer only gets a game's state through games_feed() once they have finished
--     the game or marked it "skip".
--   * Playoff games whose matchup gives away an earlier result are "held" per viewer
--     (private.is_held). Held games are left out of feeds, alerts and friends' statuses.

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Reference data (public, spoiler-safe)
-- ---------------------------------------------------------------------------

create table public.leagues (
  id            text primary key,
  name          text not null,
  short_name    text not null,
  sport         text not null,
  espn_path     text not null,
  espn_params   text not null default '',
  featured_only boolean not null default false,  -- college: list ranked + starred by default
  sort          int not null default 0
);

create table public.teams (
  id         text primary key,
  league_id  text not null references public.leagues(id),
  name       text not null,
  short_name text,
  abbrev     text,
  logo_url   text,
  color      text
);
create index teams_name_idx on public.teams (lower(name));

create table public.events (
  id        text primary key,
  league_id text not null references public.leagues(id),
  name      text not null,
  season    int not null
);

create table public.games (
  id            text primary key,
  league_id     text not null references public.leagues(id),
  event_id      text references public.events(id),
  home_team_id  text references public.teams(id),
  away_team_id  text references public.teams(id),
  title         text,                 -- round label, e.g. "East 1st Round"
  starts_at     timestamptz,
  time_tbd      boolean not null default false,
  venue         text,
  broadcast     text,
  schedule_note text check (schedule_note in ('postponed', 'canceled')),
  round         int,                  -- playoff round order within the event; null otherwise
  series_id     text,
  game_number   int,
  series_length int,
  placeholder   boolean not null default false,  -- "if necessary" slot the feed hasn't listed
  featured      boolean not null default true,
  hold          boolean not null default false,  -- matchup depends on earlier games
  reveal_after  timestamptz,                     -- held games open to everyone after this
  removed       boolean not null default false,  -- unneeded series game, after the hold window
  updated_at    timestamptz not null default now()
);
create index games_starts_idx on public.games (starts_at);
create index games_event_idx on public.games (event_id, round);
create index games_home_idx on public.games (home_team_id);
create index games_away_idx on public.games (away_team_id);
create index games_series_idx on public.games (series_id);

-- ---------------------------------------------------------------------------
-- Private data (never reachable through the API)
-- ---------------------------------------------------------------------------

create table private.game_state (
  game_id    text primary key references public.games(id) on delete cascade,
  state      text not null check (state in ('scheduled', 'live', 'final', 'cancelled')),
  ended_at   timestamptz,
  updated_at timestamptz not null default now()
);

create table private.game_feeders (
  game_id   text not null references public.games(id) on delete cascade,
  feeder_id text not null references public.games(id) on delete cascade,
  primary key (game_id, feeder_id)
);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at   timestamptz not null default now()
);

create table public.friendships (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  friend_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create table public.invites (
  code       text primary key,
  inviter_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.watch_status (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  game_id       text not null references public.games(id) on delete cascade,
  intent        text check (intent in ('live', 'later', 'skip')),
  finished_at   timestamptz,
  auto_finished boolean not null default false,
  updated_at    timestamptz not null default now(),
  primary key (user_id, game_id),
  check (intent is not null or finished_at is not null)
);
create index watch_status_game_idx on public.watch_status (game_id);

create table public.stars (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  kind      text not null check (kind in ('game', 'team', 'event', 'league')),
  target_id text not null,
  primary key (user_id, kind, target_id)
);

create table public.alerts (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  friend_id  uuid not null references public.profiles(id) on delete cascade,
  game_id    text not null references public.games(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  unique (user_id, friend_id, game_id)
);
create index alerts_user_idx on public.alerts (user_id, created_at desc);

-- A viewer's choice to look ahead in a bracket, up to and including `round`.
create table public.reveals (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  event_id text not null references public.events(id) on delete cascade,
  round    int not null,
  primary key (user_id, event_id)
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendships f where f.user_id = a and f.friend_id = b);
$$;

-- Has `uid` finished (or waved off) every played game that decides this matchup?
create function private.feeders_done(uid uuid, gid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.game_feeders f where f.game_id = gid)
     and exists (select 1 from public.games g
                 where g.id = gid and g.home_team_id is not null and g.away_team_id is not null)
     and not exists (
       select 1
       from private.game_feeders f
       join private.game_state s on s.game_id = f.feeder_id
       where f.game_id = gid
         and s.state <> 'cancelled'
         and not exists (
           select 1 from public.watch_status w
           where w.user_id = uid and w.game_id = f.feeder_id
             and (w.finished_at is not null or w.intent = 'skip')));
$$;

create function private.is_held(uid uuid, gid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select g.hold
       and (g.reveal_after is null or now() < g.reveal_after)
       and not exists (select 1 from public.reveals r
                       where r.user_id = uid and r.event_id = g.event_id and r.round >= g.round)
       and not private.feeders_done(uid, gid)
    from public.games g where g.id = gid), false);
$$;

create function private.is_starred(uid uuid, g public.games) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.stars s
    where s.user_id = uid
      and ((s.kind = 'game' and s.target_id = g.id)
        or (s.kind = 'team' and s.target_id in (g.home_team_id, g.away_team_id))
        or (s.kind = 'event' and s.target_id = g.event_id)
        or (s.kind = 'league' and s.target_id = g.league_id)));
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.leagues enable row level security;
alter table public.teams enable row level security;
alter table public.events enable row level security;
alter table public.games enable row level security;
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.invites enable row level security;
alter table public.watch_status enable row level security;
alter table public.stars enable row level security;
alter table public.alerts enable row level security;
alter table public.reveals enable row level security;
alter table private.game_state enable row level security;
alter table private.game_feeders enable row level security;

create policy "read leagues" on public.leagues for select to authenticated using (true);
create policy "read teams" on public.teams for select to authenticated using (true);
create policy "read events" on public.events for select to authenticated using (true);
-- Games are read through games_feed(), which applies the hold rules.

create policy "read own and friends' profiles" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.is_friend((select auth.uid()), id));
create policy "update own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "read own friendships" on public.friendships for select to authenticated
  using (user_id = (select auth.uid()));

create policy "read own invite" on public.invites for select to authenticated
  using (inviter_id = (select auth.uid()));

create policy "read own and friends' statuses" on public.watch_status for select to authenticated
  using (user_id = (select auth.uid())
         or (private.is_friend((select auth.uid()), user_id)
             and not private.is_held((select auth.uid()), game_id)));
create policy "insert own status" on public.watch_status for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "update own status" on public.watch_status for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own status" on public.watch_status for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "own stars" on public.stars for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "read own alerts" on public.alerts for select to authenticated
  using (user_id = (select auth.uid()));
create policy "update own alerts" on public.alerts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "read own reveals" on public.reveals for select to authenticated
  using (user_id = (select auth.uid()));

-- Explicit grants, so nothing depends on a project's default privileges.
grant select on public.leagues, public.teams, public.events, public.friendships, public.invites,
  public.reveals to authenticated;
grant select, update on public.profiles, public.alerts to authenticated;
grant select, insert, update, delete on public.watch_status, public.stars to authenticated;
grant all on all tables in schema public to service_role;

revoke all on all tables in schema public from anon;
revoke insert, update, delete on public.leagues, public.teams, public.events, public.games,
  public.friendships, public.invites, public.alerts, public.reveals from authenticated;
revoke select on public.games from authenticated;
revoke insert, delete on public.profiles from authenticated;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Fan'), 40))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.touch_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger watch_status_touch before insert or update on public.watch_status
  for each row execute function private.touch_status();

-- When someone finishes a game, alert friends who starred it (directly or through a
-- team, event or league) -- unless the game is held for that friend, since the alert
-- itself would reveal the matchup.
create function private.alert_friends() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.finished_at is null then return new; end if;
  if tg_op = 'UPDATE' and old.finished_at is not null then return new; end if;
  if exists (select 1 from private.game_state s
             where s.game_id = new.game_id and s.state = 'cancelled') then
    return new;
  end if;
  insert into public.alerts (user_id, friend_id, game_id)
  select f.friend_id, new.user_id, new.game_id
  from public.friendships f
  join public.games g on g.id = new.game_id
  where f.user_id = new.user_id
    and private.is_starred(f.friend_id, g)
    and not private.is_held(f.friend_id, g.id)
  on conflict do nothing;
  return new;
end $$;

create trigger watch_status_alert after insert or update of finished_at on public.watch_status
  for each row execute function private.alert_friends();

-- ---------------------------------------------------------------------------
-- Client API
-- ---------------------------------------------------------------------------

create function private.team_json(tid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'short_name', t.short_name,
                            'abbrev', t.abbrev, 'logo_url', t.logo_url, 'color', t.color)
  from public.teams t where t.id = tid;
$$;

-- The one way clients read games. Leaves out held and removed games, and only
-- includes `state` for games the caller has finished or marked "skip".
create function public.games_feed(
  p_from  timestamptz default null,
  p_to    timestamptz default null,
  p_team  text default null,
  p_event text default null,
  p_ids   text[] default null
) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as uid),
  visible as (
    select g.*
    from public.games g, me
    where me.uid is not null
      and not g.removed
      and (p_ids is null or g.id = any (p_ids))
      and (p_team is null or p_team in (g.home_team_id, g.away_team_id))
      and (p_event is null or g.event_id = p_event)
      and (p_from is null or g.starts_at >= p_from or (g.starts_at is null and p_event is not null))
      and (p_to is null or g.starts_at < p_to or (g.starts_at is null and p_event is not null))
      and (p_ids is not null or p_team is not null or p_event is not null
           or (p_from is not null and p_to is not null))
      and not (g.hold and private.is_held(me.uid, g.id))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id,
    'league_id', g.league_id,
    'event_id', g.event_id,
    'event_name', e.name,
    'title', g.title,
    'starts_at', g.starts_at,
    'time_tbd', g.time_tbd,
    'venue', g.venue,
    'broadcast', g.broadcast,
    'schedule_note', g.schedule_note,
    'round', g.round,
    'game_number', g.game_number,
    'series_length', g.series_length,
    'featured', g.featured,
    'home', private.team_json(g.home_team_id),
    'away', private.team_json(g.away_team_id),
    'intent', w.intent,
    'finished_at', w.finished_at,
    'auto_finished', coalesce(w.auto_finished, false),
    'state', case when w.finished_at is not null or w.intent = 'skip' then s.state end,
    'starred', private.is_starred(me.uid, g),
    'game_starred', exists (select 1 from public.stars st
                            where st.user_id = me.uid and st.kind = 'game' and st.target_id = g.id),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', p.id, 'name', p.display_name,
               'intent', fw.intent, 'finished', fw.finished_at is not null)
             order by p.display_name)
      from public.watch_status fw
      join public.friendships f on f.user_id = me.uid and f.friend_id = fw.user_id
      join public.profiles p on p.id = fw.user_id
      where fw.game_id = g.id), '[]'::jsonb)
  ) order by g.starts_at nulls last, g.game_number nulls last, g.id), '[]'::jsonb)
  from visible g
  cross join me
  left join public.events e on e.id = g.event_id
  left join public.watch_status w on w.user_id = me.uid and w.game_id = g.id
  left join private.game_state s on s.game_id = g.id;
$$;

-- Look one round further into a bracket. Always succeeds and returns nothing, so the
-- response itself says nothing about whether anything was hidden.
create function public.reveal_next_round(p_event text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  next_round int;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select min(g.round) into next_round
  from public.games g
  where g.event_id = p_event and not g.removed and g.hold and private.is_held(uid, g.id);
  if next_round is null then return; end if;
  insert into public.reveals (user_id, event_id, round) values (uid, p_event, next_round)
  on conflict (user_id, event_id) do update set round = greatest(public.reveals.round, excluded.round);
end $$;

create function public.my_invite_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  c text;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select code into c from public.invites where inviter_id = uid;
  if c is null then
    c := translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=', 'xyz');
    insert into public.invites (code, inviter_id) values (c, uid);
  end if;
  return c;
end $$;

create function public.invite_info(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'inviter_id', p.id,
    'name', p.display_name,
    'is_self', p.id = auth.uid(),
    'already_friends', private.is_friend(auth.uid(), p.id))
  from public.invites i join public.profiles p on p.id = i.inviter_id
  where i.code = p_code and auth.uid() is not null;
$$;

create function public.accept_invite(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  inviter uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select inviter_id into inviter from public.invites where code = p_code;
  if inviter is null then raise exception 'invite not found'; end if;
  if inviter = uid then raise exception 'that is your own invite'; end if;
  insert into public.friendships (user_id, friend_id) values (uid, inviter), (inviter, uid)
  on conflict do nothing;
  return inviter;
end $$;

create function public.remove_friend(p_friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  delete from public.friendships
  where (user_id = uid and friend_id = p_friend) or (user_id = p_friend and friend_id = uid);
end $$;

-- ---------------------------------------------------------------------------
-- Ingest (service role only): called by the sync Edge Function with sanitized data
-- ---------------------------------------------------------------------------

-- Last date a series could still be playing: the latest known start, plus two days
-- for each slot the feed has not dated yet.
create function private.series_end(sid text) returns timestamptz
language sql stable set search_path = '' as $$
  select max(g.starts_at) + make_interval(days => 2 * (count(*) filter (where g.starts_at is null))::int)
  from public.games g where g.series_id = sid;
$$;

create function private.refresh_event(eid text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  first_round int;
begin
  delete from private.game_feeders f using public.games g
  where g.id = f.game_id and g.event_id = eid;

  insert into private.game_feeders (game_id, feeder_id)
  select distinct g.id, fg.id
  from public.games g
  cross join lateral unnest(array[g.home_team_id, g.away_team_id]) as t(team_id)
  cross join lateral (
    select max(p.round) as r from public.games p
    where p.event_id = eid and p.round < g.round and t.team_id in (p.home_team_id, p.away_team_id)
  ) prev
  join public.games fg
    on fg.event_id = eid and fg.round = prev.r and t.team_id in (fg.home_team_id, fg.away_team_id)
  where g.event_id = eid and g.round is not null and t.team_id is not null;

  select min(round) into first_round from public.games where event_id = eid and round is not null;

  update public.games g set
    hold = x.hold,
    reveal_after = case when x.hold then x.reveal_after end
  from (
    select g2.id,
      (exists (select 1 from private.game_feeders f where f.game_id = g2.id)
        or ((g2.home_team_id is null or g2.away_team_id is null) and g2.round > first_round)) as hold,
      case
        when exists (select 1 from private.game_feeders f join public.games fg on fg.id = f.feeder_id
                     where f.game_id = g2.id and fg.series_id is not null)
          then (select max(private.series_end(fg.series_id)) + interval '3 days'
                from private.game_feeders f join public.games fg on fg.id = f.feeder_id
                where f.game_id = g2.id and fg.series_id is not null)
        when g2.series_id is not null then null
        else (select min(r.starts_at) from public.games r
              where r.event_id = eid and r.round = g2.round)
      end as reveal_after
    from public.games g2
    where g2.event_id = eid and g2.round is not null
  ) x
  where g.id = x.id and (g.hold is distinct from x.hold
                         or g.reveal_after is distinct from (case when x.hold then x.reveal_after end));
end $$;

create function public.ingest_games(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  ph text;
  finals text[];
  touched_events text[];
  n_games int := 0;
begin
  -- Teams and events
  insert into public.teams (id, league_id, name, short_name, abbrev, logo_url, color)
  select distinct on (t ->> 'id') t ->> 'id', t ->> 'league_id', t ->> 'name', t ->> 'short_name',
         t ->> 'abbrev', t ->> 'logo_url', t ->> 'color'
  from jsonb_array_elements(p -> 'games') g
  cross join lateral (values (g -> 'home'), (g -> 'away')) v(t)
  where t ->> 'id' is not null
  on conflict (id) do update set name = excluded.name, short_name = excluded.short_name,
    abbrev = excluded.abbrev, logo_url = excluded.logo_url, color = excluded.color;

  insert into public.events (id, league_id, name, season)
  select distinct on (g -> 'event' ->> 'id') g -> 'event' ->> 'id', g ->> 'league_id',
         g -> 'event' ->> 'name', (g -> 'event' ->> 'season')::int
  from jsonb_array_elements(p -> 'games') g
  where g -> 'event' ->> 'id' is not null
  on conflict (id) do update set name = excluded.name;

  -- Games
  for r in
    select g, g ->> 'id' as id, g ->> 'series_id' as series_id, (g ->> 'game_number')::int as game_number
    from jsonb_array_elements(p -> 'games') g
  loop
    n_games := n_games + 1;
    insert into public.games as t (id, league_id, event_id, home_team_id, away_team_id, title,
      starts_at, time_tbd, venue, broadcast, schedule_note, round, series_id, game_number,
      series_length, featured, updated_at)
    values (r.id, r.g ->> 'league_id', r.g -> 'event' ->> 'id', r.g -> 'home' ->> 'id',
      r.g -> 'away' ->> 'id', r.g ->> 'title', (r.g ->> 'starts_at')::timestamptz,
      coalesce((r.g ->> 'time_tbd')::boolean, false), r.g ->> 'venue', r.g ->> 'broadcast',
      r.g ->> 'schedule_note', (r.g ->> 'round')::int, r.series_id, r.game_number,
      (r.g ->> 'series_length')::int, coalesce((r.g ->> 'featured')::boolean, true), now())
    on conflict (id) do update set
      event_id = excluded.event_id, home_team_id = excluded.home_team_id,
      away_team_id = excluded.away_team_id, title = excluded.title, starts_at = excluded.starts_at,
      time_tbd = excluded.time_tbd, venue = excluded.venue, broadcast = excluded.broadcast,
      schedule_note = excluded.schedule_note, round = excluded.round,
      series_id = excluded.series_id, game_number = coalesce(excluded.game_number, t.game_number),
      series_length = excluded.series_length, featured = excluded.featured, updated_at = now();

    -- A real game replaces the placeholder that stood in for it.
    if r.series_id is not null and r.game_number is not null then
      ph := r.series_id || ':g' || r.game_number;
      if ph <> r.id and exists (select 1 from public.games where id = ph) then
        delete from public.watch_status w
          where w.game_id = ph and exists (select 1 from public.watch_status x
                                           where x.user_id = w.user_id and x.game_id = r.id);
        update public.watch_status set game_id = r.id where game_id = ph;
        delete from public.stars s
          where s.kind = 'game' and s.target_id = ph
            and exists (select 1 from public.stars x
                        where x.user_id = s.user_id and x.kind = 'game' and x.target_id = r.id);
        update public.stars set target_id = r.id where kind = 'game' and target_id = ph;
        delete from public.games where id = ph;
      end if;
    end if;
  end loop;

  -- Number series games the feed left unnumbered, by start time.
  update public.games g set game_number = x.rn
  from (
    select id, row_number() over (partition by series_id order by starts_at, id) as rn
    from public.games
    where not placeholder and series_id in (
      select distinct g2 ->> 'series_id' from jsonb_array_elements(p -> 'games') g2
      where g2 ->> 'series_id' is not null and g2 ->> 'game_number' is null)
  ) x
  where g.id = x.id and g.game_number is null;

  -- Every possible game of a series is listed: add placeholders for missing slots.
  insert into public.games (id, league_id, event_id, home_team_id, away_team_id, title, time_tbd,
    round, series_id, game_number, series_length, placeholder, featured)
  select s.series_id || ':g' || n, s.league_id, s.event_id, s.home_team_id, s.away_team_id,
         s.title, true, s.round, s.series_id, n, s.series_length, true, s.featured
  from (
    select distinct on (g.series_id) g.*
    from public.games g
    where g.series_id in (select distinct g2 ->> 'series_id' from jsonb_array_elements(p -> 'games') g2
                          where g2 ->> 'series_id' is not null)
      and g.series_length is not null and not g.placeholder
    order by g.series_id, g.game_number
  ) s
  cross join lateral generate_series(1, s.series_length) n
  where not exists (select 1 from public.games x where x.series_id = s.series_id and x.game_number = n)
  on conflict (id) do nothing;

  insert into private.game_state (game_id, state)
  select g.id, 'scheduled' from public.games g
  where g.placeholder and not exists (select 1 from private.game_state s where s.game_id = g.id);

  -- State (private). Note which games just went final.
  with incoming as (
    select g ->> 'id' as id, g ->> 'state' as state from jsonb_array_elements(p -> 'games') g
  ), prev as (
    select s.game_id, s.state from private.game_state s join incoming i on i.id = s.game_id
  ), up as (
    insert into private.game_state as s (game_id, state, ended_at, updated_at)
    select i.id, i.state, case when i.state = 'final' then now() end, now() from incoming i
    on conflict (game_id) do update set
      state = excluded.state,
      ended_at = case when excluded.state = 'final' then coalesce(s.ended_at, now()) end,
      updated_at = now()
    where s.state is distinct from excluded.state
    returning s.game_id, s.state
  )
  select array_agg(up.game_id) into finals
  from up left join prev on prev.game_id = up.game_id
  where up.state = 'final' and prev.state is distinct from 'final';

  -- A decided series: its unplayed games will not happen (kept private).
  update private.game_state s set state = 'cancelled', updated_at = now()
  from public.games g
  where g.id = s.game_id and s.state = 'scheduled'
    and g.series_id in (select distinct g2 ->> 'series_id' from jsonb_array_elements(p -> 'games') g2
                        where (g2 ->> 'series_completed')::boolean);

  -- Series games the feed stopped listing inside a fully fetched window.
  update private.game_state s set state = 'cancelled', updated_at = now()
  from public.games g, jsonb_array_elements(coalesce(p -> 'windows', '[]'::jsonb)) w
  where g.id = s.game_id and s.state = 'scheduled'
    and g.series_id is not null and not g.placeholder
    and g.league_id = w ->> 'league_id'
    and g.starts_at >= (w ->> 'from')::timestamptz and g.starts_at < (w ->> 'to')::timestamptz
    and not exists (select 1 from jsonb_array_elements(p -> 'games') g2 where g2 ->> 'id' = g.id);

  -- People watching live are done when the game is.
  if finals is not null then
    update public.watch_status set finished_at = now(), auto_finished = true
    where game_id = any (finals) and intent = 'live' and finished_at is null;
  end if;

  -- Hold rules for every bracket touched.
  select array_agg(distinct g ->> 'event_id') into touched_events
  from (select jsonb_build_object('event_id', g -> 'event' ->> 'id') as g
        from jsonb_array_elements(p -> 'games') g) x
  where g ->> 'event_id' is not null;
  if touched_events is not null then
    for r in select unnest(touched_events) as eid loop
      perform private.refresh_event(r.eid);
    end loop;
  end if;

  perform private.housekeeping();
  return jsonb_build_object('games', n_games, 'finals', coalesce(array_length(finals, 1), 0));
end $$;

-- Unneeded series games drop out of lists once the hold window has passed.
create function private.housekeeping() returns void
language sql security definer set search_path = '' as $$
  update public.games g set removed = true
  from private.game_state s
  where s.game_id = g.id and s.state = 'cancelled' and not g.removed
    and g.series_id is not null
    and now() > private.series_end(g.series_id) + interval '3 days';
$$;

-- Leagues with a game that may be in progress, for the once-a-minute poll.
create function public.live_leagues() returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct g.league_id
  from public.games g
  left join private.game_state s on s.game_id = g.id
  where g.starts_at between now() - interval '8 hours' and now() + interval '15 minutes'
    and coalesce(s.state, 'scheduled') in ('scheduled', 'live')
    and g.schedule_note is null;
$$;

revoke all on function public.ingest_games(jsonb) from public, anon, authenticated;
revoke all on function public.live_leagues() from public, anon, authenticated;
grant execute on function public.ingest_games(jsonb) to service_role;
grant execute on function public.live_leagues() to service_role;

revoke all on function public.games_feed(timestamptz, timestamptz, text, text, text[]) from public, anon;
revoke all on function public.reveal_next_round(text) from public, anon;
revoke all on function public.my_invite_code() from public, anon;
revoke all on function public.invite_info(text) from public, anon;
revoke all on function public.accept_invite(text) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.games_feed(timestamptz, timestamptz, text, text, text[]) to authenticated;
grant execute on function public.reveal_next_round(text) to authenticated;
grant execute on function public.my_invite_code() to authenticated;
grant execute on function public.invite_info(text) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime and seed data
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.watch_status, public.alerts, public.friendships;

insert into public.leagues (id, name, short_name, sport, espn_path, espn_params, featured_only, sort) values
  ('nfl', 'National Football League', 'NFL', 'football', 'football/nfl', '', false, 10),
  ('nba', 'National Basketball Association', 'NBA', 'basketball', 'basketball/nba', '', false, 20),
  ('nhl', 'National Hockey League', 'NHL', 'hockey', 'hockey/nhl', '', false, 30),
  ('mlb', 'Major League Baseball', 'MLB', 'baseball', 'baseball/mlb', '', false, 40),
  ('cfb', 'College Football', 'CFB', 'football', 'football/college-football', 'groups=80&limit=400', true, 50),
  ('mbb', 'Men''s College Basketball', 'CBB', 'basketball', 'basketball/mens-college-basketball', 'groups=50&limit=400', true, 60),
  ('epl', 'Premier League', 'EPL', 'soccer', 'soccer/eng.1', '', false, 70),
  ('mls', 'Major League Soccer', 'MLS', 'soccer', 'soccer/usa.1', '', false, 80),
  ('ucl', 'UEFA Champions League', 'UCL', 'soccer', 'soccer/uefa.champions', '', false, 90),
  ('wc', 'FIFA World Cup', 'World Cup', 'soccer', 'soccer/fifa.world', '', false, 100);
