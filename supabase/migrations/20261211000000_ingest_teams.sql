-- Stores a league's full team list, so teams can be searched for and starred when their
-- league has no games in the sync window (the off-season). Called by the sync function.
create function public.ingest_teams(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  insert into public.teams (id, league_id, name, short_name, abbrev, logo_url, color)
  select distinct on (t ->> 'id') t ->> 'id', t ->> 'league_id', t ->> 'name', t ->> 'short_name',
         t ->> 'abbrev', t ->> 'logo_url', t ->> 'color'
  from jsonb_array_elements(p) t
  where t ->> 'id' is not null and t ->> 'name' is not null
    and exists (select 1 from public.leagues l where l.id = t ->> 'league_id')
  on conflict (id) do update set name = excluded.name, short_name = excluded.short_name,
    abbrev = excluded.abbrev, logo_url = coalesce(excluded.logo_url, public.teams.logo_url),
    color = coalesce(excluded.color, public.teams.color);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.ingest_teams(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_teams(jsonb) to service_role;
