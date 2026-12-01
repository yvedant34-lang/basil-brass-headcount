-- One call a minute to POST /api/tick. The URL and the secret live in Supabase Vault, not here.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Run by `npm run setup`, so the secret goes straight from your machine into Vault.
create or replace function basil.configure_tick(tick_url text, tick_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare existing uuid;
begin
  if tick_url !~ '^https://[A-Za-z0-9.-]+/api/tick$' then raise exception 'tick_url must be https and end in /api/tick'; end if;
  if length(tick_secret) < 32 then raise exception 'tick_secret is too short'; end if;
  select id into existing from vault.secrets where name = 'basil_tick_url';
  if existing is null then perform vault.create_secret(tick_url, 'basil_tick_url'); else perform vault.update_secret(existing, tick_url); end if;
  select id into existing from vault.secrets where name = 'basil_tick_secret';
  if existing is null then perform vault.create_secret(tick_secret, 'basil_tick_secret'); else perform vault.update_secret(existing, tick_secret); end if;
end $$;
revoke all on function basil.configure_tick(text, text) from public, anon, authenticated;
grant execute on function basil.configure_tick(text, text) to basil_app;

create or replace function basil.call_tick() returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := u.decrypted_secret,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000)
  from vault.decrypted_secrets u, vault.decrypted_secrets s
  where u.name = 'basil_tick_url' and s.name = 'basil_tick_secret'
$$;
revoke all on function basil.call_tick() from public, anon, authenticated, basil_app;

select cron.schedule('basil-tick', '* * * * *', 'select basil.call_tick()');
select cron.schedule('basil-cron-cleanup', '17 0 * * *', $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);
