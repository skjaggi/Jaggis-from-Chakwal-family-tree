-- Undo 2026-11-29-owner-storage.sql: no owner, no Storage page numbers, no warning email.
-- Nothing else in the family tree is touched.
begin;
select cron.unschedule(jobid) from cron.job where jobname = 'storage-alert';
delete from public.app_secrets where name = 'storage_alert_key';
drop table if exists public.storage_alerts;
drop function if exists public.owner_storage_report();
drop function if exists public._storage_report();
drop function if exists public.is_site_owner();
drop table if exists public.site_owners;
commit;
