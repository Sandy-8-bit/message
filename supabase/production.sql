-- Production only. Run as the migration owner. Configure both secrets in Vault first.
do $$
declare base text; bearer text;
begin
 select decrypted_secret into strict base from vault.decrypted_secrets where name='app_url';
 select decrypted_secret into strict bearer from vault.decrypted_secrets where name='worker_secret';
 if base !~ '^https://[a-zA-Z0-9.-]+$' or length(bearer)<32 then
 raise exception 'Check app_url and worker_secret in Vault'; end if;
 perform public.wake('sync');
end $$;
-- Check HTTP result separately after commit.
select jobname,schedule,active from cron.job where jobname in ('message-worker','message-sync');
