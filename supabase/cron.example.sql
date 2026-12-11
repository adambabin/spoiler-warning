-- Schedules the sync Edge Function. Run once in the Supabase SQL editor after deploying
-- the function, replacing the two placeholders. Not a migration: the values are per-project.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co', 'project_url');
select vault.create_secret('YOUR-SERVICE-ROLE-KEY', 'service_role_key');

-- Every minute: game state for leagues with a game on (does nothing otherwise).
select cron.schedule('sync-live', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/sync?mode=live',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
    timeout_milliseconds := 55000);
$$);

-- Every four hours: schedules for the past 2 days and the next 14.
select cron.schedule('sync-schedule', '17 */4 * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/sync?mode=schedule',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
    timeout_milliseconds := 140000);
$$);
