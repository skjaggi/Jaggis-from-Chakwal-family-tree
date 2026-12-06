-- 6 Dec 2026: Senior Admin, one step above Admin.
-- Family tree database (jaggi-family-tree). Rollback: 2026-12-06-senior-admins.rollback.sql
-- Nothing in the tree, the members or the books is changed or deleted. This adds
-- one small table (who is a Senior Admin; the site owner is added at once), a
-- few functions and a check on role changes, and moves the Book maker and Ask AI
-- rules from "admins" to "Senior Admins". So no backup is needed.
-- Safe to run more than once. Paste into Supabase → SQL Editor → Run.

-- ---------------------------------------------------------------- senior admins
-- Senior Admin (6 Dec 2026) is one step above Admin. Senior Admins are
-- admins who also: make or remove admins, use the Book maker and Ask AI, and
-- use "View as a member". Admins keep everything else (the whole tree with no
-- approval, removals, Members, Review). Being a Senior Admin is kept in its
-- own table, not in profiles.role, so an admin cannot promote themselves; only
-- the site owner adds or removes Senior Admins (set_senior_admin below).
create table if not exists public.senior_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now()
);
alter table public.senior_admins enable row level security;
revoke all on public.senior_admins from anon, authenticated;

-- The site owner is always a Senior Admin.
insert into public.senior_admins (user_id) select user_id from public.site_owners on conflict (user_id) do nothing;

-- A Senior Admin is still an admin (profiles.role = 'admin'), so everything
-- that checks is_admin() keeps working for them.
create or replace function public.is_senior_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.senior_admins s join public.profiles p on p.id = s.user_id
                  where s.user_id = auth.uid() and p.role = 'admin');
$$;
revoke all on function public.is_senior_admin() from public, anon;
grant execute on function public.is_senior_admin() to authenticated;

-- Which accounts are Senior Admins, for the Members page (admins only).
create or replace function public.senior_admin_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select user_id from public.senior_admins where public.is_admin();
$$;
revoke all on function public.senior_admin_ids() from public, anon;
grant execute on function public.senior_admin_ids() to authenticated;

-- Site owner only: make someone a Senior Admin (they become an admin too), or
-- take it away (they stay an admin).
create or replace function public.set_senior_admin(u uuid, make boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_site_owner() then
    raise exception 'Only the site owner can make or remove Senior Admins' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles where id = u) then raise exception 'That account has not signed in yet'; end if;
  if make then
    update profiles set role = 'admin' where id = u and role <> 'admin';
    insert into senior_admins (user_id, added_by) values (u, auth.uid()) on conflict (user_id) do nothing;
  else
    if exists (select 1 from site_owners where user_id = u) then
      raise exception 'The site owner is always a Senior Admin';
    end if;
    delete from senior_admins where user_id = u;
  end if;
end $$;
revoke all on function public.set_senior_admin(uuid, boolean) from public, anon;
grant execute on function public.set_senior_admin(uuid, boolean) to authenticated;

-- Only Senior Admins make or remove admins: from the website, changing
-- someone's role, inviting someone as an admin, or deleting an admin's
-- account all need a Senior Admin. A Senior Admin's own role can't be lowered
-- until the site owner takes Senior Admin away.
create or replace function public._is_senior(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.senior_admins where user_id = u);
$$;
revoke all on function public._is_senior(uuid) from public, anon;
grant execute on function public._is_senior(uuid) to authenticated;

-- Runs as the caller, so it only checks changes made from the website (the
-- database's own functions, such as set_senior_admin, are not stopped).
create or replace function public._guard_admin_roles() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'profiles' then
    if tg_op = 'DELETE' then
      if old.role = 'admin' and not public.is_senior_admin() then
        raise exception 'Only a Senior Admin can remove an admin' using errcode = '42501';
      end if;
      return old;
    end if;
    if new.role is distinct from old.role then
      if not public.is_senior_admin() then
        raise exception 'Only a Senior Admin can make or remove admins' using errcode = '42501';
      end if;
      if public._is_senior(new.id) then
        raise exception 'This person is a Senior Admin. The site owner must take that away first.';
      end if;
    end if;
    return new;
  end if;
  -- invites
  if new.role = 'admin' and (tg_op = 'INSERT' or old.role is distinct from new.role)
     and not public.is_senior_admin() then
    raise exception 'Only a Senior Admin can invite someone as an admin' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_admin_roles on public.profiles;
create trigger guard_admin_roles before update or delete on public.profiles
  for each row execute function public._guard_admin_roles();
drop trigger if exists guard_admin_roles on public.invites;
create trigger guard_admin_roles before insert or update on public.invites
  for each row execute function public._guard_admin_roles();

-- Book maker: Senior Admins only. Shared book links still open for anyone
-- who has the link (shared_book() is unchanged).
drop policy if exists "admin manages book drafts" on public.book_drafts;
drop policy if exists "senior admin manages book drafts" on public.book_drafts;
create policy "senior admin manages book drafts" on public.book_drafts for all to authenticated
  using (public.is_senior_admin()) with check (public.is_senior_admin());
drop policy if exists "admin manages book photos" on storage.objects;
drop policy if exists "senior admin manages book photos" on storage.objects;
create policy "senior admin manages book photos" on storage.objects for all to authenticated
  using (bucket_id = 'book-photos' and public.is_senior_admin())
  with check (bucket_id = 'book-photos' and public.is_senior_admin());
drop policy if exists "admin manages book shares" on public.book_shares;
drop policy if exists "senior admin manages book shares" on public.book_shares;
create policy "senior admin manages book shares" on public.book_shares for all to authenticated
  using (public.is_senior_admin()) with check (public.is_senior_admin());
drop policy if exists "admin manages shared book photos" on storage.objects;
drop policy if exists "senior admin manages shared book photos" on storage.objects;
create policy "senior admin manages shared book photos" on storage.objects for all to authenticated
  using (bucket_id = 'book-shared' and public.is_senior_admin())
  with check (bucket_id = 'book-shared' and public.is_senior_admin());

-- Ask AI: Senior Admins only (the ask-tree and research-person functions
-- check senior_admins too).
drop policy if exists "admin reads ai settings" on public.ai_settings;
drop policy if exists "senior admin reads ai settings" on public.ai_settings;
create policy "senior admin reads ai settings" on public.ai_settings for select to authenticated
  using (public.is_senior_admin());
drop policy if exists "admin changes ai settings" on public.ai_settings;
drop policy if exists "senior admin changes ai settings" on public.ai_settings;
create policy "senior admin changes ai settings" on public.ai_settings for update to authenticated
  using (public.is_senior_admin()) with check (public.is_senior_admin());
drop policy if exists "admin reads ai usage" on public.ai_usage;
drop policy if exists "senior admin reads ai usage" on public.ai_usage;
create policy "senior admin reads ai usage" on public.ai_usage for select to authenticated
  using (public.is_senior_admin());
drop policy if exists "admin reads ai findings" on public.ai_findings;
drop policy if exists "senior admin reads ai findings" on public.ai_findings;
create policy "senior admin reads ai findings" on public.ai_findings for select to authenticated
  using (public.is_senior_admin());
drop policy if exists "admin reviews ai findings" on public.ai_findings;
drop policy if exists "senior admin reviews ai findings" on public.ai_findings;
create policy "senior admin reviews ai findings" on public.ai_findings for update to authenticated
  using (public.is_senior_admin()) with check (public.is_senior_admin() and status in ('pending', 'used', 'declined'));
drop policy if exists "admin removes ai findings" on public.ai_findings;
drop policy if exists "senior admin removes ai findings" on public.ai_findings;
create policy "senior admin removes ai findings" on public.ai_findings for delete to authenticated
  using (public.is_senior_admin());
