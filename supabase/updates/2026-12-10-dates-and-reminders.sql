-- 10 Dec 2026: exact dates and "Coming up" reminder emails, from the family product.
-- Family tree database (jaggi-family-tree). Undo: 2026-12-10-dates-and-reminders.rollback.sql
-- Nothing in the tree or the members is changed or deleted. This adds four
-- small tables (birthdays, anniversaries, death_days, reminder_emails), a few
-- functions, a key for the daily run and the daily run itself. So no backup is needed.
-- Deploy the coming-up function first (verify_jwt off).
-- Safe to run more than once. Paste into Supabase → SQL Editor → Run.
begin;
-- ---------------------------------------------------------------- birthdays, anniversaries, days of death
-- Optional exact dates (Sunil, 10 Dec 2026, from the family product): the
-- tree keeps only years; a day and month for a birthday, a wedding
-- anniversary or a day of death live in three small tables, seen by signed-in
-- family members only, never by visitors or Google. Any member can add one;
-- whoever added it, a branch admin who looks after that person (or either
-- partner), or the admin can change or remove it. Allowed for those who have
-- passed away too: it is family history.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;
revoke execute on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

create table if not exists public.birthdays (
  person_id uuid primary key references public.people (id) on delete cascade,
  month smallint not null check (month between 1 and 12),
  day smallint not null check (day between 1 and 31),
  added_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- No 31 April or 30 February (29 February is allowed).
  constraint birthdays_real_day check (day <= case when month = 2 then 29 when month in (4, 6, 9, 11) then 30 else 31 end)
);
create table if not exists public.death_days (
  person_id uuid primary key references public.people (id) on delete cascade,
  month smallint not null check (month between 1 and 12),
  day smallint not null check (day between 1 and 31),
  added_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint death_days_real_day check (day <= case when month = 2 then 29 when month in (4, 6, 9, 11) then 30 else 31 end)
);
create table if not exists public.anniversaries (
  union_id uuid primary key references public.unions (id) on delete cascade,
  month smallint not null check (month between 1 and 12),
  day smallint not null check (day between 1 and 31),
  added_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint anniversaries_real_day check (day <= case when month = 2 then 29 when month in (4, 6, 9, 11) then 30 else 31 end)
);

-- Who may change a birthday or day of death: whoever added it, a branch admin of that person, or the admin.
create or replace function public.can_edit_birthday(p uuid, adder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.is_member() and (adder = auth.uid() or public._can_manage_person(auth.uid(), p, 'person')));
$$;
revoke execute on function public.can_edit_birthday(uuid, uuid) from public, anon;
grant execute on function public.can_edit_birthday(uuid, uuid) to authenticated;

-- Whether the signed-in user looks after either partner of a marriage.
create or replace function public.can_manage_union(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_member() and exists (
    select 1 from public.unions x where x.id = u
      and (public._can_manage_person(auth.uid(), x.partner_a, 'person')
        or public._can_manage_person(auth.uid(), x.partner_b, 'person'))));
$$;
revoke execute on function public.can_manage_union(uuid) from public, anon;
grant execute on function public.can_manage_union(uuid) to authenticated;

create or replace function public.can_edit_anniversary(u uuid, adder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_member() and (adder = auth.uid() or public.can_manage_union(u)));
$$;
revoke execute on function public.can_edit_anniversary(uuid, uuid) from public, anon;
grant execute on function public.can_edit_anniversary(uuid, uuid) to authenticated;

-- Who added it stays as it was; the time is filled in here.
create or replace function public._birthdays_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.added_by := coalesce(auth.uid(), new.added_by);
  else new.added_by := old.added_by;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists birthdays_stamp on public.birthdays;
create trigger birthdays_stamp before insert or update on public.birthdays
  for each row execute function public._birthdays_stamp();
drop trigger if exists death_days_stamp on public.death_days;
create trigger death_days_stamp before insert or update on public.death_days
  for each row execute function public._birthdays_stamp();
drop trigger if exists anniversaries_stamp on public.anniversaries;
create trigger anniversaries_stamp before insert or update on public.anniversaries
  for each row execute function public._birthdays_stamp();

alter table public.birthdays enable row level security;
alter table public.death_days enable row level security;
alter table public.anniversaries enable row level security;
-- Visitors read nothing: no policy lets them see a row.
grant select on public.birthdays, public.death_days, public.anniversaries to anon;
grant select, insert, update, delete on public.birthdays, public.death_days, public.anniversaries to authenticated;

drop policy if exists "family sees birthdays" on public.birthdays;
create policy "family sees birthdays" on public.birthdays for select to authenticated
  using (public.is_admin() or public.is_member());
drop policy if exists "family adds birthdays" on public.birthdays;
create policy "family adds birthdays" on public.birthdays for insert to authenticated
  with check (public.is_admin() or public.is_member());
drop policy if exists "change birthdays" on public.birthdays;
create policy "change birthdays" on public.birthdays for update to authenticated
  using (public.can_edit_birthday(person_id, added_by))
  with check (public.can_edit_birthday(person_id, added_by));
drop policy if exists "remove birthdays" on public.birthdays;
create policy "remove birthdays" on public.birthdays for delete to authenticated
  using (public.can_edit_birthday(person_id, added_by));

drop policy if exists "family sees death days" on public.death_days;
create policy "family sees death days" on public.death_days for select to authenticated
  using (public.is_admin() or public.is_member());
drop policy if exists "family adds death days" on public.death_days;
create policy "family adds death days" on public.death_days for insert to authenticated
  with check (public.is_admin() or public.is_member());
drop policy if exists "change death days" on public.death_days;
create policy "change death days" on public.death_days for update to authenticated
  using (public.can_edit_birthday(person_id, added_by))
  with check (public.can_edit_birthday(person_id, added_by));
drop policy if exists "remove death days" on public.death_days;
create policy "remove death days" on public.death_days for delete to authenticated
  using (public.can_edit_birthday(person_id, added_by));

drop policy if exists "family sees anniversaries" on public.anniversaries;
create policy "family sees anniversaries" on public.anniversaries for select to authenticated
  using (public.is_admin() or public.is_member());
drop policy if exists "family adds anniversaries" on public.anniversaries;
create policy "family adds anniversaries" on public.anniversaries for insert to authenticated
  with check (public.is_admin() or public.is_member());
drop policy if exists "change anniversaries" on public.anniversaries;
create policy "change anniversaries" on public.anniversaries for update to authenticated
  using (public.can_edit_anniversary(union_id, added_by))
  with check (public.can_edit_anniversary(union_id, added_by));
drop policy if exists "remove anniversaries" on public.anniversaries;
create policy "remove anniversaries" on public.anniversaries for delete to authenticated
  using (public.can_edit_anniversary(union_id, added_by));

-- Fill in or correct a marriage year from the Edit form (four digits, or
-- empty to clear it): the admin, or a branch admin of either partner.
create or replace function public.set_marriage_year(u uuid, yr text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.unions where id = u) then
    raise exception 'That marriage is no longer in the tree';
  end if;
  if not public.can_manage_union(u) then
    raise exception 'Only the admin, or the branch admin of one of the couple, can change the marriage year';
  end if;
  yr := nullif(trim(coalesce(yr, '')), '');
  if yr is not null and (yr !~ '^[0-9]{4}$' or yr::int < 1500 or yr::int > extract(year from now())::int) then
    raise exception 'Please write the marriage year as four digits, for example 1956';
  end if;
  update public.unions set start_date = yr where id = u;
end $$;
revoke execute on function public.set_marriage_year(uuid, text) from public, anon;
grant execute on function public.set_marriage_year(uuid, text) to authenticated;

-- ---------------------------------------------------------------- reminder emails
-- "Coming up" by email: a member can ask for an email every Monday (the
-- coming week) or on the 1st of each month. Off unless the member turns it
-- on; each member sees and changes only their own choice. The token is for
-- the "Stop these emails" link in every email, which works without signing in.
create table if not exists public.reminder_emails (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  frequency text not null check (frequency in ('weekly', 'monthly')),
  token uuid not null default gen_random_uuid() unique,
  last_sent date,
  created_at timestamptz not null default now()
);
alter table public.reminder_emails enable row level security;
revoke all on public.reminder_emails from anon;
grant select, insert, update, delete on public.reminder_emails to authenticated;
drop policy if exists "own reminder emails" on public.reminder_emails;
create policy "own reminder emails" on public.reminder_emails for all to authenticated
  using (user_id = auth.uid() and public.is_member())
  with check (user_id = auth.uid() and public.is_member());

-- Whose branch-only details a member may see (as my_visible_people() does for
-- the signed-in user), for the coming-up function, which runs without anyone
-- signed in. Only the service role can call it.
create or replace function public.visible_people_for(u uuid) returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  return query select public.my_visible_people();
end $$;
revoke execute on function public.visible_people_for(uuid) from public, anon, authenticated;
grant execute on function public.visible_people_for(uuid) to service_role;
commit;

-- The daily run, at 7:00 Arizona time (14:00 UTC), calls the coming-up
-- function, which emails whoever is due that day (Mondays and the 1st).
-- pg_cron and pg_net are already on (2026-11-13-weekly-summary.sql).
insert into public.app_secrets (name, value)
values ('reminders_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;
select cron.unschedule(jobid) from cron.job where jobname = 'coming-up-emails';
select cron.schedule('coming-up-emails', '0 14 * * *', $job$
  select net.http_post(
    url := 'https://nxsaixeotbijfizievoq.supabase.co/functions/v1/coming-up',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-key', (select value from public.app_secrets where name = 'reminders_key')),
    body := '{}'::jsonb)
$job$);

-- Check: one row, all four tables there (0 to start with) and the daily run scheduled (1).
select (select count(*) from public.birthdays) as birthdays,
       (select count(*) from public.anniversaries) as anniversaries,
       (select count(*) from public.death_days) as death_days,
       (select count(*) from public.reminder_emails) as reminder_emails,
       (select count(*) from cron.job where jobname = 'coming-up-emails') as daily_run;
