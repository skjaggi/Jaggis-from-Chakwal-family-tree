-- 29 Nov 2026: the site owner's Storage page and the 80% warning email.
-- Family tree database (jaggi-family-tree). Rollback: 2026-11-29-owner-storage.rollback.sql
-- Nothing existing is changed or deleted: this only adds two small tables,
-- three functions and one daily schedule, so no backup is needed.
-- Safe to run more than once. Paste into Supabase → SQL Editor → Run.

-- ---------------------------------------------------------------- site owner and storage limits
-- The site owner (Sunil, 29 Nov 2026) is one step above the admins: only the
-- owner sees the Storage page (My account > Storage) with how full the free
-- Supabase plan is. Being owner is kept in its own table, not in profiles.role,
-- so an admin cannot make themselves owner, and the website cannot read or
-- change the table at all (row security on, no policies, no grants).
create table if not exists public.site_owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.site_owners enable row level security;
revoke all on public.site_owners from anon, authenticated;

create or replace function public.is_site_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.site_owners where user_id = auth.uid());
$$;
revoke all on function public.is_site_owner() from public, anon;
grant execute on function public.is_site_owner() to authenticated;

-- How full the free plan is: files (1 GB), database (500 MB), files per
-- storage bucket and the 10 biggest files. Downloads per month are not kept
-- in the database, so the page links to Supabase's Usage page for those.
-- Not callable from the website: owner_storage_report() below checks first,
-- and the daily warning email (storage-alert) calls it with the server key.
create or replace function public._storage_report() returns jsonb
language sql stable security definer set search_path = public, storage as $$
  with f as (
    select bucket_id, name, created_at, coalesce((metadata->>'size')::bigint, 0) as bytes
      from storage.objects
  )
  select jsonb_build_object(
    'checked_at', now(),
    'db_bytes', pg_database_size(current_database()),
    'db_limit', 500 * 1024 * 1024::bigint,
    'files_bytes', (select coalesce(sum(bytes), 0) from f),
    'files_count', (select count(*) from f),
    'files_limit', 1024 * 1024 * 1024::bigint,
    'buckets', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'files', n, 'bytes', b) order by b desc)
                          from (select bucket_id, count(*) as n, sum(bytes) as b from f group by bucket_id) x), '[]'::jsonb),
    'biggest', coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'name', name, 'bytes', bytes, 'created_at', created_at) order by bytes desc)
                          from (select * from f order by bytes desc limit 10) y), '[]'::jsonb)
  );
$$;
revoke all on function public._storage_report() from public, anon, authenticated;
grant execute on function public._storage_report() to service_role;

create or replace function public.owner_storage_report() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_site_owner() then
    raise exception 'Only the site owner can see storage limits' using errcode = '42501';
  end if;
  return public._storage_report();
end $$;
revoke all on function public.owner_storage_report() from public, anon;
grant execute on function public.owner_storage_report() to authenticated;

-- The owner: Sunil's own account (the same account as the Creator badge).
-- Stops with an error, changing nothing, if that account is not found.
do $$ begin
  if not exists (select 1 from auth.users where id = '80115979-6027-4f4a-939e-7fbad4c489a2') then
    raise exception 'Sunil''s account was not found. Nothing was changed.';
  end if;
  insert into public.site_owners (user_id) values ('80115979-6027-4f4a-939e-7fbad4c489a2') on conflict do nothing;
end $$;

-- ---------------------------------------------------------------- the 80% warning email
-- Once a day the storage-alert server function looks at the numbers and emails
-- the owner when files or the database pass 80% of the free plan. One email per
-- measure per month, remembered here (the website cannot read this table).
create table if not exists public.storage_alerts (
  measure text not null,
  month text not null,
  percent int not null,
  sent_at timestamptz not null default now(),
  primary key (measure, month)
);
alter table public.storage_alerts enable row level security;
revoke all on public.storage_alerts from anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;
insert into public.app_secrets (name, value)
values ('storage_alert_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

-- Every day at 7:00 Arizona time (14:00 UTC).
select cron.unschedule(jobid) from cron.job where jobname = 'storage-alert';
select cron.schedule('storage-alert', '0 14 * * *', $job$
  select net.http_post(
    url := 'https://nxsaixeotbijfizievoq.supabase.co/functions/v1/storage-alert',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-key', (select value from public.app_secrets where name = 'storage_alert_key')),
    body := '{}'::jsonb)
$job$);

-- Check: this should show one row, your own email address.
select u.email as site_owner from public.site_owners o join auth.users u on u.id = o.user_id;
