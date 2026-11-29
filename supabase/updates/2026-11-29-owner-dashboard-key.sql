-- 29 Nov 2026: let the Owner dashboard on app.sjaggi.com read this site's storage
-- numbers (the same numbers as the Storage page: files, database, biggest files).
-- Family tree database (jaggi-family-tree). Rollback: 2026-11-29-owner-dashboard-key.rollback.sql
-- Adds one private key and one function; nothing else changes. Safe to run more than once.
-- The function answers only to someone who has the key, and only with storage numbers
-- (no names, no family data). The key is shown at the end: copy it into the family
-- product's Edge Function secret JAGGI_OWNER_KEY.
insert into public.app_secrets (name, value)
values ('owner_report_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

create or replace function public.owner_storage_report_by_key(k text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if k is null or length(k) < 32
     or not exists (select 1 from public.app_secrets where name = 'owner_report_key' and value = k) then
    raise exception 'Wrong key' using errcode = '42501';
  end if;
  return public._storage_report();
end $$;
revoke all on function public.owner_storage_report_by_key(text) from public;
grant execute on function public.owner_storage_report_by_key(text) to anon, authenticated;

-- Copy this key (one long line of letters and numbers).
select value as copy_this_key from public.app_secrets where name = 'owner_report_key';
