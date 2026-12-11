-- Spoiler-rule tests. Run against a database with the migrations applied:
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rules.sql
--
-- Everything happens in one transaction that is rolled back.

begin;

create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
end $$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- Ids of the games a signed-in user's feed returns for an event.
create function pg_temp.feed_ids(eid text) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'id' order by x ->> 'id'), '{}')
  from jsonb_array_elements(public.games_feed(p_event => eid)) x;
$$;

create function pg_temp.feed_game(gid text) returns jsonb language sql as $$
  select public.games_feed(p_ids => array[gid]) -> 0;
$$;

-- One sanitized game, as the sync function would send it.
create function pg_temp.g(
  id text, league text, home text, away text, starts timestamptz, state text default 'scheduled',
  event text default null, round int default null, title text default null,
  series_len int default null, game_no int default null, series_done boolean default false
) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', id, 'league_id', league,
    'home', case when home is not null then jsonb_build_object('id', home, 'league_id', league, 'name', home) end,
    'away', case when away is not null then jsonb_build_object('id', away, 'league_id', league, 'name', away) end,
    'starts_at', starts, 'state', state, 'title', title,
    'event', case when event is not null then jsonb_build_object('id', event, 'name', event, 'season', 2099) end,
    'round', round,
    'series_id', case when series_len is not null
      then event || ':r' || round || ':' || least(home, away) || '~' || greatest(home, away) end,
    'series_length', series_len, 'game_number', game_no, 'series_completed', series_done));
$$;

create function pg_temp.ingest(variadic games jsonb[]) returns void language sql as $$
  select public.ingest_games(jsonb_build_object('games', to_jsonb(games), 'windows', '[]'::jsonb));
$$;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'ann@test.local', '{"full_name":"Ann"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.local', '{}'),
  ('00000000-0000-0000-0000-00000000000c', 'cat@test.local', '{}');

\set ann '''00000000-0000-0000-0000-00000000000a'''
\set bob '''00000000-0000-0000-0000-00000000000b'''
\set cat '''00000000-0000-0000-0000-00000000000c'''

select pg_temp.ok((select display_name from public.profiles where id = :ann) = 'Ann', 'profile created from sign-up name');
select pg_temp.ok((select display_name from public.profiles where id = :bob) = 'bob', 'profile falls back to email name');

-- ---------------------------------------------------------------- friends
select pg_temp.as_user(:ann);
select public.my_invite_code() as code \gset
select pg_temp.ok(public.my_invite_code() = :'code', 'invite code is stable');
select pg_temp.as_user(:bob);
select pg_temp.ok((public.invite_info(:'code') ->> 'name') = 'Ann', 'invite shows who it is from');
select public.accept_invite(:'code');
select pg_temp.ok((select count(*) from public.friendships) = 1, 'bob sees one friendship (his own row)');
select pg_temp.ok((select count(*) from public.profiles) = 2, 'bob can read himself and his friend only');
select pg_temp.as_user(:cat);
select pg_temp.ok((select count(*) from public.profiles) = 1, 'a stranger reads only their own profile');

-- ---------------------------------------------------------------- state stays private
select pg_temp.as_admin();
select pg_temp.ingest(
  pg_temp.g('t:reg1', 'nfl', 't:bears', 't:lions', now() - interval '4 hours', 'final'),
  pg_temp.g('t:reg2', 'nfl', 't:bears', 't:pack', now() - interval '1 hour', 'live'));

select pg_temp.as_user(:ann);
select pg_temp.ok(pg_temp.feed_game('t:reg1') ->> 'state' is null, 'no state before you finish a game');
select pg_temp.ok(not (pg_temp.feed_game('t:reg1') ? 'score'), 'feed has no score field');
do $$ begin
  begin
    perform 1 from private.game_state;
    raise exception 'FAILED: private.game_state is readable';
  exception when insufficient_privilege then raise notice 'ok - clients cannot read private.game_state';
  end;
  begin
    perform 1 from public.games;
    raise exception 'FAILED: public.games is readable directly';
  exception when insufficient_privilege then raise notice 'ok - clients cannot read games except through the feed';
  end;
  begin
    perform public.ingest_games('{"games":[]}'::jsonb);
    raise exception 'FAILED: a client can call ingest_games';
  exception when insufficient_privilege then raise notice 'ok - clients cannot call ingest_games';
  end;
end $$;

insert into public.watch_status (user_id, game_id, intent) values (:ann, 't:reg1', 'later');
select pg_temp.ok(pg_temp.feed_game('t:reg1') ->> 'state' is null, 'still no state while watching later');
update public.watch_status set finished_at = now() where user_id = :ann and game_id = 't:reg1';
select pg_temp.ok(pg_temp.feed_game('t:reg1') ->> 'state' = 'final', 'state appears once you have finished');
insert into public.watch_status (user_id, game_id, intent) values (:ann, 't:reg2', 'skip');
select pg_temp.ok(pg_temp.feed_game('t:reg2') ->> 'state' = 'live', 'state appears if you do not care');
delete from public.watch_status where user_id = :ann and game_id = 't:reg2';

-- ---------------------------------------------------------------- friends' statuses
select pg_temp.as_user(:bob);
select pg_temp.ok(jsonb_array_length(pg_temp.feed_game('t:reg1') -> 'friends') = 1, 'a friend sees your status');
select pg_temp.ok(not (pg_temp.feed_game('t:reg1') -> 'friends' -> 0 ? 'finished_at'), 'but not when exactly you finished');
select pg_temp.as_user(:cat);
select pg_temp.ok(jsonb_array_length(pg_temp.feed_game('t:reg1') -> 'friends') = 0, 'a stranger does not');
select pg_temp.ok((select count(*) from public.watch_status) = 0, 'a stranger reads no statuses');
do $$ begin
  begin
    insert into public.watch_status (user_id, game_id, intent)
    values ('00000000-0000-0000-0000-00000000000a', 't:reg2', 'live');
    raise exception 'FAILED: wrote a status for someone else';
  exception when insufficient_privilege then raise notice 'ok - cannot write a status for someone else';
  end;
end $$;

-- ---------------------------------------------------------------- auto-finish and alerts
select pg_temp.as_user(:bob);
insert into public.watch_status (user_id, game_id, intent) values (:bob, 't:reg2', 'live');
select pg_temp.as_user(:ann);
insert into public.stars (user_id, kind, target_id) values (:ann, 'team', 't:bears');
select pg_temp.ok((pg_temp.feed_game('t:reg2') ->> 'starred')::boolean, 'a starred team stars its games');
select pg_temp.as_admin();
select pg_temp.ingest(pg_temp.g('t:reg2', 'nfl', 't:bears', 't:pack', now() - interval '1 hour', 'final'));
select pg_temp.ok((select finished_at is not null and auto_finished from public.watch_status
                   where user_id = :bob and game_id = 't:reg2'), 'a live watcher is finished when the game ends');
select pg_temp.as_user(:ann);
select pg_temp.ok((select count(*) from public.alerts where game_id = 't:reg2' and friend_id = :bob) = 1,
                  'the friend who starred the team is alerted');
select pg_temp.as_user(:cat);
select pg_temp.ok((select count(*) from public.alerts) = 0, 'nobody else is');

-- ---------------------------------------------------------------- series
-- Two first-round series and the second-round game between their winners.
select pg_temp.as_admin();
select pg_temp.ingest(
  pg_temp.g('t:a1', 'nba', 't:knicks', 't:heat', now() - interval '6 days', 'final', 'ev:nba', 20, 'East 1st Round', 7, 1),
  pg_temp.g('t:a2', 'nba', 't:knicks', 't:heat', now() - interval '4 days', 'final', 'ev:nba', 20, 'East 1st Round', 7, 2),
  pg_temp.g('t:a3', 'nba', 't:heat', 't:knicks', now() - interval '2 days', 'final', 'ev:nba', 20, 'East 1st Round', 7, 3),
  pg_temp.g('t:a4', 'nba', 't:heat', 't:knicks', now() - interval '3 hours', 'live', 'ev:nba', 20, 'East 1st Round', 7, 4),
  pg_temp.g('t:a5', 'nba', 't:knicks', 't:heat', now() + interval '2 days', 'scheduled', 'ev:nba', 20, 'East 1st Round', 7, 5),
  pg_temp.g('t:b1', 'nba', 't:celts', 't:bucks', now() - interval '5 days', 'final', 'ev:nba', 20, 'East 1st Round', 7, 1));

select pg_temp.ok((select count(*) from public.games where series_id like 'ev:nba:r20:t:heat~%') = 7,
                  'every possible game of a series is listed');
select pg_temp.ok((select count(*) from public.games where series_id like 'ev:nba:r20:t:heat~%' and placeholder) = 2,
                  'slots the feed has not listed become placeholders');

select pg_temp.as_user(:ann);
insert into public.watch_status (user_id, game_id, intent) values (:ann, 'ev:nba:r20:t:heat~t:knicks:g6', 'later');

-- The Knicks sweep. Game 5 was listed, game 6 was a placeholder; the feed now also lists
-- the next-round game.
select pg_temp.as_admin();
select pg_temp.ingest(
  pg_temp.g('t:a4', 'nba', 't:heat', 't:knicks', now() - interval '3 hours', 'final', 'ev:nba', 20, 'East 1st Round', 7, 4, true),
  pg_temp.g('t:b1', 'nba', 't:celts', 't:bucks', now() - interval '5 days', 'final', 'ev:nba', 20, 'East 1st Round', 7, 1, true),
  pg_temp.g('t:c1', 'nba', 't:knicks', 't:celts', now() + interval '1 day', 'scheduled', 'ev:nba', 40, 'East Semifinals', 7, 1));

select pg_temp.ok((select state from private.game_state where game_id = 't:a5') = 'cancelled',
                  'unneeded games are cancelled privately');
select pg_temp.ok((select hold from public.games where id = 't:c1'), 'the next-round game is held');
select pg_temp.ok((select reveal_after > now() + interval '8 days' from public.games where id = 't:c1'),
                  'until 3 days after the last possible game of the feeding series');

select pg_temp.as_user(:ann);
select pg_temp.ok(pg_temp.feed_ids('ev:nba') @> array['t:a5', 'ev:nba:r20:t:heat~t:knicks:g7'],
                  'unneeded games still look scheduled to someone who has not caught up');
select pg_temp.ok(pg_temp.feed_game('t:a5') ->> 'state' is null, 'with no state');
select pg_temp.ok(not ('t:c1' = any (pg_temp.feed_ids('ev:nba'))), 'the next round is not in the feed');
select pg_temp.ok(public.games_feed(now() - interval '30 days', now() + interval '30 days') @? '$[*] ? (@.id == "t:a1")'
                  and not public.games_feed(now() - interval '30 days', now() + interval '30 days') @? '$[*] ? (@.id == "t:c1")',
                  'nor in a date feed');
select pg_temp.ok(not public.games_feed(p_team => 't:knicks') @? '$[*] ? (@.id == "t:c1")', 'nor on the team page');
select pg_temp.ok(jsonb_array_length(public.games_feed(p_ids => array['t:c1'])) = 0, 'nor by asking for it by id');

-- Bob is caught up on both series and starts watching the next round.
select pg_temp.as_user(:bob);
insert into public.watch_status (user_id, game_id, intent, finished_at)
select :bob, id, 'live', now() from (values ('t:a1'), ('t:a2'), ('t:a3'), ('t:a4'), ('t:b1')) v(id);
select pg_temp.ok('t:c1' = any (pg_temp.feed_ids('ev:nba')), 'finishing the feeding series reveals the next round');
insert into public.watch_status (user_id, game_id, intent, finished_at) values (:bob, 't:c1', 'live', now());

select pg_temp.as_user(:ann);
insert into public.stars (user_id, kind, target_id) values (:ann, 'team', 't:knicks');
select pg_temp.ok((select count(*) from public.watch_status where game_id = 't:c1') = 0,
                  'a friend''s status on a held game is hidden');
select pg_temp.ok((select count(*) from public.alerts where game_id = 't:c1') = 0,
                  'and so is the alert, even for a starred team');
select pg_temp.ok((select count(*) from public.alerts where game_id = 't:a4' and friend_id = :bob) = 0,
                  'no alert for games finished before the star existed');

-- Ann chooses to look ahead.
select public.reveal_next_round('ev:nba');
select pg_temp.ok('t:c1' = any (pg_temp.feed_ids('ev:nba')), 'peeking at the next round reveals it');
select pg_temp.ok((select count(*) from public.watch_status where game_id = 't:c1') = 1,
                  'and the friend''s status with it');
select public.reveal_next_round('ev:nba');
select pg_temp.ok((select round from public.reveals where user_id = :ann) = 40, 'peeking again when nothing is hidden changes nothing');

-- A real game replaces its placeholder and keeps statuses set on it.
select pg_temp.as_admin();
select pg_temp.ingest(
  pg_temp.g('t:a6', 'nba', 't:heat', 't:knicks', now() + interval '4 days', 'scheduled', 'ev:nba', 20, 'East 1st Round', 7, 6));
select pg_temp.ok(not exists (select 1 from public.games where id = 'ev:nba:r20:t:heat~t:knicks:g6'),
                  'a listed game replaces its placeholder');
select pg_temp.ok((select intent from public.watch_status where user_id = :ann and game_id = 't:a6') = 'later',
                  'and inherits statuses set on it');

-- Once the hold window has passed, unneeded games drop out and the next round opens.
update public.games set starts_at = starts_at - interval '30 days' where series_id like 'ev:nba:r20:%' and starts_at is not null;
select pg_temp.ingest(
  pg_temp.g('t:c1', 'nba', 't:knicks', 't:celts', now() + interval '1 day', 'scheduled', 'ev:nba', 40, 'East Semifinals', 7, 1));
select pg_temp.ok((select removed from public.games where id = 't:a5'), 'unneeded games are removed after the window');
select pg_temp.ok(not (select removed from public.games where id = 't:a4'), 'played games are kept');
select pg_temp.as_user(:cat);
select pg_temp.ok('t:c1' = any (pg_temp.feed_ids('ev:nba')), 'after the window the next round is open to everyone');
select pg_temp.ok(not ('t:a5' = any (pg_temp.feed_ids('ev:nba'))), 'and removed games are gone from the feed');

-- ---------------------------------------------------------------- single-game rounds
select pg_temp.as_admin();
select pg_temp.ingest(
  pg_temp.g('t:w1', 'nfl', 't:bears', 't:rams', now() - interval '1 day', 'final', 'ev:nfl', 10, 'Wild Card'),
  pg_temp.g('t:w2', 'nfl', 't:bills', 't:jags', now() - interval '20 hours', 'final', 'ev:nfl', 10, 'Wild Card'),
  pg_temp.g('t:w3', 'nfl', null, null, now() + interval '1 hours', 'scheduled', 'ev:nfl', 10, 'Wild Card'),
  pg_temp.g('t:d1', 'nfl', 't:hawks', 't:bears', now() + interval '6 days', 'scheduled', 'ev:nfl', 40, 'Divisional'),
  pg_temp.g('t:d2', 'nfl', null, null, now() + interval '7 days', 'scheduled', 'ev:nfl', 40, 'Divisional'),
  pg_temp.g('t:sb', 'nfl', null, null, now() + interval '30 days', 'scheduled', 'ev:nfl', 70, 'Super Bowl'));

select pg_temp.ok(not (select hold from public.games where id = 't:w3'), 'first-round TBD slots are not held');
select pg_temp.ok((select hold from public.games where id = 't:d1'), 'a game fed by an earlier round is held');
select pg_temp.ok((select hold from public.games where id = 't:d2'), 'later-round TBD slots are held');
select pg_temp.ok((select reveal_after = (select min(starts_at) from public.games where event_id = 'ev:nfl' and round = 40)
                   from public.games where id = 't:d1'), 'until its own round begins');
select pg_temp.ok((select count(*) from private.game_feeders where game_id = 't:d1') = 1,
                  'a team with a bye has no feeding game');

select pg_temp.as_user(:cat);
select pg_temp.ok(pg_temp.feed_ids('ev:nfl') = array['t:w1', 't:w2', 't:w3'], 'only the current round is listed');
insert into public.watch_status (user_id, game_id, finished_at) values (:cat, 't:w1', now());
select pg_temp.ok('t:d1' = any (pg_temp.feed_ids('ev:nfl')), 'finishing the feeding game reveals that matchup only');
select pg_temp.ok(not ('t:d2' = any (pg_temp.feed_ids('ev:nfl'))), 'other matchups stay hidden');
select public.reveal_next_round('ev:nfl');
select pg_temp.ok('t:d2' = any (pg_temp.feed_ids('ev:nfl')) and not ('t:sb' = any (pg_temp.feed_ids('ev:nfl'))),
                  'peeking opens one round at a time');

rollback;
