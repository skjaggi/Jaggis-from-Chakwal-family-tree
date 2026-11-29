-- Undo 2026-11-29-owner-dashboard-key.sql: the Owner dashboard can no longer read this site's numbers.
begin;
drop function if exists public.owner_storage_report_by_key(text);
delete from public.app_secrets where name = 'owner_report_key';
commit;
