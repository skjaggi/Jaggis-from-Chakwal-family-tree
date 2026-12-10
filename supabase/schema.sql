-- Jaggi Family Tree: database schema for Supabase (Postgres).
-- Run this once in the Supabase SQL editor, then run seed.sql.
-- It is safe to re-run: objects are created "if not exists" or replaced.
--
-- How the pieces fit:
--   people           one row per person; names are public (the tree is public)
--   person_details   dates, places, profession, notes, sources; each row is
--                    'public' or 'branch' (only that person's branch can read it)
--   parent_child     parent links: biological / adoptive / step / foster,
--                    and 'confirmed' or 'uncertain' (e.g. "Gokal Chand or Chunni Lal")
--   unions           marriages, including divorced / widowed, several per person
--   profiles         one per signed-in user: role (admin/member) and the person
--                    in the tree that the user is
--   invites          emails allowed to sign in; nobody else can create a login
--   change_requests  every add/edit/photo from a member waits here until the
--                    admin approves it; approving applies it to the tree
--
-- "Branch" rule: a member can read branch-only details of everyone descended
-- from their generation-4 ancestor (and from their spouse's generation-4
-- ancestor), their direct ancestors, and the spouses of all of those.
-- The level is set in public.branch_level() below.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  title text,                      -- honorific such as "Bakhshi"
  given_name text not null check (length(trim(given_name)) > 0),
  surname text,
  other_names text,                -- married names, nicknames, other spellings
  gender text not null default 'unknown' check (gender in ('male', 'female', 'other', 'unknown')),
  generation int,                  -- 1 = Bakhshi Bhanna Mal Jaggi
  birth_order int,                 -- order among siblings when birth dates are unknown
  is_living boolean,               -- null = not known (treated as living for privacy)
  photo_path text,                 -- "<person id>/<file>" inside the photo bucket, or "img/<file>" shipped with the site
  photo_visibility text not null default 'branch' check (photo_visibility in ('public', 'branch')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.person_details (
  person_id uuid primary key references public.people (id) on delete cascade,
  visibility text not null default 'branch' check (visibility in ('public', 'branch')),
  birth_date text,                 -- free text so "c. 1890" or "1933?" are allowed
  birth_place text,
  death_date text,
  death_place text,
  profession text,
  notes text,
  sources text,                    -- where the information came from
  uncertainty text,                -- what is not certain about this person
  updated_at timestamptz not null default now()
);

create table if not exists public.parent_child (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references public.people (id) on delete cascade,
  child_id uuid not null references public.people (id) on delete cascade,
  kind text not null default 'biological' check (kind in ('biological', 'adoptive', 'step', 'foster')),
  confidence text not null default 'confirmed' check (confidence in ('confirmed', 'uncertain')),
  note text,
  unique (parent_id, child_id),
  check (parent_id <> child_id)
);
alter table public.people add column if not exists birth_order int;
create index if not exists parent_child_child_idx on public.parent_child (child_id);

create table if not exists public.unions (
  id uuid primary key default gen_random_uuid(),
  partner_a uuid not null references public.people (id) on delete cascade,
  partner_b uuid not null references public.people (id) on delete cascade,
  status text not null default 'married' check (status in ('married', 'divorced', 'widowed', 'separated', 'partners')),
  start_date text,
  end_date text,
  sort_order int not null default 0,  -- order of marriages for the same person
  note text,
  check (partner_a <> partner_b)
);
create index if not exists unions_a_idx on public.unions (partner_a);
create index if not exists unions_b_idx on public.unions (partner_b);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'member' check (role in ('admin', 'member')),
  person_id uuid references public.people (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.invites (
  email text primary key check (email = lower(email)),
  display_name text,
  role text not null default 'member' check (role in ('admin', 'member')),
  person_id uuid references public.people (id) on delete set null,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);

create table if not exists public.change_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('add_person', 'edit_person', 'add_link', 'remove_link', 'set_photo', 'remove_photo', 'delete_person')),
  target_person_id uuid references public.people (id) on delete set null,
  payload jsonb not null,
  summary text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid default auth.uid() references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  result_person_id uuid
);
create index if not exists change_requests_status_idx on public.change_requests (status, submitted_at);

-- ---------------------------------------------------------------- helpers

create or replace function public.branch_level() returns int
language sql immutable as $$ select 4 $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Everyone whose branch-only details the signed-in user may read.
create or replace function public.my_visible_people() returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive
  me as (
    select person_id as id from public.profiles where id = auth.uid() and person_id is not null
  ),
  me_and_spouses as (
    select id from me
    union
    select case when u.partner_a = me.id then u.partner_b else u.partner_a end
    from public.unions u join me on me.id in (u.partner_a, u.partner_b)
  ),
  anc as (
    select id from me_and_spouses
    union
    select pc.parent_id from public.parent_child pc join anc on pc.child_id = anc.id
  ),
  roots as (
    select a.id from anc a join public.people p on p.id = a.id where p.generation = public.branch_level()
    union
    select id from me_and_spouses
  ),
  des as (
    select id from roots
    union
    select pc.child_id from public.parent_child pc join des on pc.parent_id = des.id
  ),
  line as (
    select id from des union select id from anc
  )
  select id from line
  union
  select case when u.partner_a = l.id then u.partner_b else u.partner_a end
  from public.unions u join line l on l.id in (u.partner_a, u.partner_b);
$$;

create or replace function public.can_see_branch(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or p in (select public.my_visible_people());
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists people_touch on public.people;
create trigger people_touch before update on public.people
  for each row execute function public.touch_updated_at();
drop trigger if exists person_details_touch on public.person_details;
create trigger person_details_touch before update on public.person_details
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- sign-up gate

-- Only invited emails can create a login. Runs when Supabase Auth creates a user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  inv public.invites;
begin
  select * into inv from public.invites where email = lower(new.email);
  if not found then
    raise exception 'This email address has not been invited to the family tree.';
  end if;
  insert into public.profiles (id, email, display_name, role, person_id)
  values (new.id, lower(new.email), coalesce(inv.display_name, split_part(new.email, '@', 1)), inv.role, inv.person_id)
  on conflict (id) do nothing;
  -- A login counts as "signed in" only once they actually sign in (see
  -- below). Invited logins are created before invited_at is stamped.
  if new.last_sign_in_at is not null then
    update public.invites set accepted_at = now() where email = inv.email;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_user_signed_in() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.last_sign_in_at is not null and new.last_sign_in_at is distinct from old.last_sign_in_at then
    update public.invites set accepted_at = now() where email = lower(new.email) and accepted_at is null;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_signed_in on auth.users;
create trigger on_auth_user_signed_in after update of last_sign_in_at on auth.users
  for each row when (new.last_sign_in_at is not null and old.last_sign_in_at is distinct from new.last_sign_in_at)
  execute function public.handle_user_signed_in();

-- Any signed-in family member can invite a relative, always as a member.
-- The invite works at once; the admin sees who invited whom and can remove it.
create or replace function public.invite_relative(email text, display_name text default null, person_id uuid default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(email));
begin
  if not exists (select 1 from profiles where id = auth.uid()) then
    raise exception 'Please sign in first';
  end if;
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Please enter a valid email address';
  end if;
  if exists (select 1 from invites i where i.email = e) then
    raise exception '% has already been invited', e;
  end if;
  if person_id is not null and not exists (select 1 from people p where p.id = person_id) then
    raise exception 'That person is not in the tree';
  end if;
  insert into invites (email, display_name, role, person_id, invited_by)
  values (e, nullif(trim(display_name), ''), 'member', person_id, auth.uid());
end $$;

revoke execute on function public.invite_relative(text, text, uuid) from public, anon;
grant execute on function public.invite_relative(text, text, uuid) to authenticated;

-- ---------------------------------------------------------------- applying changes

create or replace function public._text(j jsonb, k text) returns text
language sql immutable as $$ select nullif(trim(j ->> k), '') $$;

create or replace function public._check_choice(v text, allowed text[], what text) returns text
language plpgsql immutable as $$
begin
  if v is not null and not (v = any (allowed)) then
    raise exception 'Invalid % "%"', what, v;
  end if;
  return v;
end $$;

-- Applies one change request to the tree. Called only from approve_change_request.
create or replace function public._apply_change(r public.change_requests, extra jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p jsonb := coalesce(r.payload -> 'person', '{}'::jsonb);
  d jsonb := coalesce(r.payload -> 'details', '{}'::jsonb);
  l jsonb := r.payload -> 'link';
  pid uuid;
  other uuid;
  other_gen int;
  new_gen int;
  living boolean;
begin
  if r.kind = 'add_person' then
    if public._text(p, 'given_name') is null then
      raise exception 'A first name is required';
    end if;
    living := case when p ? 'is_living' and jsonb_typeof(p -> 'is_living') = 'boolean' then (p ->> 'is_living')::boolean end;
    if l is not null then
      other := (l ->> 'of')::uuid;
      select generation into other_gen from people where id = other;
      if not found then raise exception 'The related person no longer exists'; end if;
      new_gen := case l ->> 'as'
        when 'child' then other_gen + 1
        when 'parent' then other_gen - 1
        when 'spouse' then other_gen
        else null end;
    end if;
    insert into people (title, given_name, surname, other_names, gender, generation, is_living)
    values (
      public._text(p, 'title'), public._text(p, 'given_name'), public._text(p, 'surname'),
      public._text(p, 'other_names'),
      coalesce(public._check_choice(public._text(p, 'gender'), array['male','female','other','unknown'], 'gender'), 'unknown'),
      new_gen, living)
    returning id into pid;
    insert into person_details (person_id, visibility, birth_date, birth_place, death_date, death_place, profession, notes, sources, uncertainty)
    values (
      pid,
      coalesce(public._check_choice(public._text(d, 'visibility'), array['public','branch'], 'visibility'),
               'branch'),  -- new details start as Family branch only
      public._text(d, 'birth_date'), public._text(d, 'birth_place'),
      public._text(d, 'death_date'), public._text(d, 'death_place'),
      public._text(d, 'profession'), public._text(d, 'notes'),
      public._text(d, 'sources'), public._text(d, 'uncertainty'));
    if l is not null then
      if l ->> 'as' = 'child' then
        insert into parent_child (parent_id, child_id, kind, confidence)
        values (other, pid,
          coalesce(public._check_choice(public._text(l, 'kind'), array['biological','adoptive','step','foster'], 'relationship'), 'biological'),
          coalesce(public._check_choice(public._text(l, 'confidence'), array['confirmed','uncertain'], 'confidence'), 'confirmed'));
        -- Also link the child to the parent's spouse when one was chosen.
        if public._text(l, 'other_parent') is not null then
          insert into parent_child (parent_id, child_id, kind, confidence)
          values ((l ->> 'other_parent')::uuid, pid,
            coalesce(public._text(l, 'kind'), 'biological'),
            coalesce(public._text(l, 'confidence'), 'confirmed'))
          on conflict do nothing;
        end if;
      elsif l ->> 'as' = 'parent' then
        insert into parent_child (parent_id, child_id, kind, confidence)
        values (pid, other,
          coalesce(public._check_choice(public._text(l, 'kind'), array['biological','adoptive','step','foster'], 'relationship'), 'biological'),
          coalesce(public._check_choice(public._text(l, 'confidence'), array['confirmed','uncertain'], 'confidence'), 'confirmed'));
      elsif l ->> 'as' = 'spouse' then
        insert into unions (partner_a, partner_b, status, start_date, end_date, sort_order)
        values (other, pid,
          coalesce(public._check_choice(public._text(l, 'status'), array['married','divorced','widowed','separated','partners'], 'marriage status'), 'married'),
          public._text(l, 'start_date'), public._text(l, 'end_date'),
          (select count(*) from unions where other in (partner_a, partner_b)));
      else
        raise exception 'Unknown relationship "%"', l ->> 'as';
      end if;
    end if;
    return pid;

  elsif r.kind = 'edit_person' then
    pid := (r.payload ->> 'person_id')::uuid;
    if not exists (select 1 from people where id = pid) then raise exception 'That person no longer exists'; end if;
    update people set
      title       = case when p ? 'title' then public._text(p, 'title') else title end,
      given_name  = case when p ? 'given_name' then coalesce(public._text(p, 'given_name'), given_name) else given_name end,
      surname     = case when p ? 'surname' then public._text(p, 'surname') else surname end,
      other_names = case when p ? 'other_names' then public._text(p, 'other_names') else other_names end,
      gender      = case when p ? 'gender' then coalesce(public._check_choice(public._text(p, 'gender'), array['male','female','other','unknown'], 'gender'), 'unknown') else gender end,
      is_living   = case when p ? 'is_living' then
                      case when jsonb_typeof(p -> 'is_living') = 'boolean' then (p ->> 'is_living')::boolean end
                    else is_living end
    where id = pid;
    insert into person_details (person_id) values (pid) on conflict do nothing;
    update person_details set
      visibility  = case when d ? 'visibility' then coalesce(public._check_choice(public._text(d, 'visibility'), array['public','branch'], 'visibility'), visibility) else visibility end,
      birth_date  = case when d ? 'birth_date' then public._text(d, 'birth_date') else birth_date end,
      birth_place = case when d ? 'birth_place' then public._text(d, 'birth_place') else birth_place end,
      death_date  = case when d ? 'death_date' then public._text(d, 'death_date') else death_date end,
      death_place = case when d ? 'death_place' then public._text(d, 'death_place') else death_place end,
      profession  = case when d ? 'profession' then public._text(d, 'profession') else profession end,
      notes       = case when d ? 'notes' then public._text(d, 'notes') else notes end,
      sources     = case when d ? 'sources' then public._text(d, 'sources') else sources end,
      uncertainty = case when d ? 'uncertainty' then public._text(d, 'uncertainty') else uncertainty end
    where person_id = pid;
    return pid;

  elsif r.kind = 'add_link' then
    if r.payload ->> 'type' = 'parent_child' then
      insert into parent_child (parent_id, child_id, kind, confidence, note)
      values ((r.payload ->> 'parent_id')::uuid, (r.payload ->> 'child_id')::uuid,
        coalesce(public._check_choice(public._text(r.payload, 'kind'), array['biological','adoptive','step','foster'], 'relationship'), 'biological'),
        coalesce(public._check_choice(public._text(r.payload, 'confidence'), array['confirmed','uncertain'], 'confidence'), 'confirmed'),
        public._text(r.payload, 'note'))
      on conflict (parent_id, child_id) do update set kind = excluded.kind, confidence = excluded.confidence, note = excluded.note;
      return (r.payload ->> 'child_id')::uuid;
    elsif r.payload ->> 'type' = 'union' then
      insert into unions (partner_a, partner_b, status, start_date, end_date, note, sort_order)
      values ((r.payload ->> 'partner_a')::uuid, (r.payload ->> 'partner_b')::uuid,
        coalesce(public._check_choice(public._text(r.payload, 'status'), array['married','divorced','widowed','separated','partners'], 'marriage status'), 'married'),
        public._text(r.payload, 'start_date'), public._text(r.payload, 'end_date'), public._text(r.payload, 'note'),
        (select count(*) from unions where (r.payload ->> 'partner_a')::uuid in (partner_a, partner_b)));
      return (r.payload ->> 'partner_a')::uuid;
    end if;
    raise exception 'Unknown link type';

  elsif r.kind = 'remove_link' then
    if r.payload ->> 'type' = 'parent_child' then
      delete from parent_child where id = (r.payload ->> 'id')::uuid;
    elsif r.payload ->> 'type' = 'union' then
      delete from unions where id = (r.payload ->> 'id')::uuid;
    else
      raise exception 'Unknown link type';
    end if;
    return r.target_person_id;

  elsif r.kind = 'set_photo' then
    pid := (r.payload ->> 'person_id')::uuid;
    -- The admin's browser copies the photo out of the pending bucket and
    -- passes its final path in "extra".
    if public._text(extra, 'final_path') is null then
      raise exception 'The photo has not been copied into place yet';
    end if;
    update people set
      photo_path = public._text(extra, 'final_path'),
      photo_visibility = coalesce(public._check_choice(public._text(r.payload, 'visibility'), array['public','branch'], 'visibility'), 'branch')
    where id = pid;
    if not found then raise exception 'That person no longer exists'; end if;
    return pid;

  elsif r.kind = 'remove_photo' then
    pid := (r.payload ->> 'person_id')::uuid;
    update people set photo_path = null where id = pid;
    if not found then raise exception 'That person no longer exists'; end if;
    return pid;

  elsif r.kind = 'delete_person' then
    pid := (r.payload ->> 'person_id')::uuid;
    delete from people where id = pid;
    return null;
  end if;

  raise exception 'Unknown change type %', r.kind;
end $$;

create or replace function public.approve_change_request(request_id uuid, note text default null, extra jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r public.change_requests;
  result uuid;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can approve changes';
  end if;
  select * into r from change_requests where id = request_id for update;
  if not found then raise exception 'Change request not found'; end if;
  if r.status <> 'pending' then raise exception 'This change was already %', r.status; end if;
  result := public._apply_change(r, coalesce(extra, '{}'::jsonb));
  update change_requests
     set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = note, result_person_id = result
   where id = request_id;
  return result;
end $$;

create or replace function public.reject_change_request(request_id uuid, note text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only the admin can reject changes';
  end if;
  update change_requests
     set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = note
   where id = request_id and status = 'pending';
  if not found then raise exception 'No pending change with that id'; end if;
end $$;

revoke execute on function public._apply_change(public.change_requests, jsonb) from public, anon, authenticated;
revoke execute on function public.approve_change_request(uuid, text, jsonb) from public, anon;
revoke execute on function public.reject_change_request(uuid, text) from public, anon;
grant execute on function public.approve_change_request(uuid, text, jsonb) to authenticated;
grant execute on function public.reject_change_request(uuid, text) to authenticated;

-- ---------------------------------------------------------------- row level security

alter table public.people enable row level security;
alter table public.person_details enable row level security;
alter table public.parent_child enable row level security;
alter table public.unions enable row level security;
alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.change_requests enable row level security;

-- The tree itself (names and relationships) is public.
drop policy if exists "people are public" on public.people;
create policy "people are public" on public.people for select using (true);
drop policy if exists "admin writes people" on public.people;
create policy "admin writes people" on public.people for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "details by visibility" on public.person_details;
create policy "details by visibility" on public.person_details for select
  using (visibility = 'public' or public.is_admin() or person_id in (select public.my_visible_people()));
drop policy if exists "admin writes details" on public.person_details;
create policy "admin writes details" on public.person_details for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "parent links are public" on public.parent_child;
create policy "parent links are public" on public.parent_child for select using (true);
drop policy if exists "admin writes parent links" on public.parent_child;
create policy "admin writes parent links" on public.parent_child for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "unions are public" on public.unions;
create policy "unions are public" on public.unions for select using (true);
drop policy if exists "admin writes unions" on public.unions;
create policy "admin writes unions" on public.unions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read own profile or admin" on public.profiles;
create policy "read own profile or admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists "admin manages profiles" on public.profiles;
create policy "admin manages profiles" on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin deletes profiles" on public.profiles;
create policy "admin deletes profiles" on public.profiles for delete to authenticated
  using (public.is_admin());

drop policy if exists "admin manages invites" on public.invites;
create policy "admin manages invites" on public.invites for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "members read invites they sent" on public.invites;
create policy "members read invites they sent" on public.invites for select to authenticated
  using (invited_by = auth.uid());

drop policy if exists "members submit changes" on public.change_requests;
create policy "members submit changes" on public.change_requests for insert to authenticated
  with check (submitted_by = auth.uid() and status = 'pending' and reviewed_by is null and reviewed_at is null);
drop policy if exists "read own changes or admin" on public.change_requests;
create policy "read own changes or admin" on public.change_requests for select to authenticated
  using (submitted_by = auth.uid() or public.is_admin());
drop policy if exists "withdraw own pending change" on public.change_requests;
create policy "withdraw own pending change" on public.change_requests for delete to authenticated
  using ((submitted_by = auth.uid() and status = 'pending') or public.is_admin());

-- ---------------------------------------------------------------- open questions

-- Open questions: things the family is still trying to find out
-- ("Who was Kesar Mal's wife?"). Signed-in family can read and add them;
-- the admin marks them answered or removes them.
create table if not exists public.research_questions (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(trim(question)) > 0),
  person_id uuid references public.people (id) on delete set null,
  next_step text,
  status text not null default 'open' check (status in ('open', 'answered', 'dropped')),
  answer text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.research_questions enable row level security;

drop policy if exists "family reads questions" on public.research_questions;
create policy "family reads questions" on public.research_questions for select to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid()));
drop policy if exists "family adds questions" on public.research_questions;
create policy "family adds questions" on public.research_questions for insert to authenticated
  with check (created_by = auth.uid() and status = 'open' and answer is null
              and exists (select 1 from public.profiles where id = auth.uid()));
drop policy if exists "admin manages questions" on public.research_questions;
create policy "admin manages questions" on public.research_questions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "author removes own open question" on public.research_questions;
create policy "author removes own open question" on public.research_questions for delete to authenticated
  using (created_by = auth.uid() and status = 'open');

-- ---------------------------------------------------------------- photo storage

-- photos-public:  anyone can view (approved photos marked public)
-- photos-branch:  only the person's branch and the admin can view
-- photos-pending: uploads waiting for approval; only the uploader and admin see them
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('photos-public', 'photos-public', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('photos-branch', 'photos-branch', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('photos-pending', 'photos-pending', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "admin manages approved photos" on storage.objects;
create policy "admin manages approved photos" on storage.objects for all to authenticated
  using (bucket_id in ('photos-public', 'photos-branch') and public.is_admin())
  with check (bucket_id in ('photos-public', 'photos-branch') and public.is_admin());

drop policy if exists "branch reads branch photos" on storage.objects;
create policy "branch reads branch photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos-branch'
         and (storage.foldername(name))[1] in (select v::text from public.my_visible_people() v));

drop policy if exists "members upload pending photos" on storage.objects;
create policy "members upload pending photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos-pending' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "uploader or admin reads pending photos" on storage.objects;
create policy "uploader or admin reads pending photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos-pending' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "admin deletes pending photos" on storage.objects;
create policy "admin deletes pending photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos-pending' and public.is_admin());

-- ---------------------------------------------------------------- who added and updated each person
create or replace function public.person_history(p uuid)
returns table (kind text, summary text, by_name text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select cr.kind, cr.summary,
         coalesce(nullif(pr.display_name, ''), split_part(pr.email, '@', 1), 'a family member'),
         coalesce(cr.reviewed_at, cr.submitted_at)
    from change_requests cr
    left join profiles pr on pr.id = cr.submitted_by
   where cr.status = 'approved'
     and auth.uid() is not null
     and (cr.result_person_id = p
          or (cr.result_person_id is null and (cr.target_person_id = p or cr.payload->>'person_id' = p::text)))
   order by 4;
$$;
revoke all on function public.person_history(uuid) from public, anon;
grant execute on function public.person_history(uuid) to authenticated;


-- ---------------------------------------------------------------- branch owners ("This is me")
-- "This is me": a signed-in family member claims their own box and becomes
-- the "branch admin" for it. Once the admin
-- approves the claim, they look after their own part of the tree:
--   * themselves, their spouse(s), all their descendants and the descendants'
--     spouses: they can edit them, add children and spouses, change photos,
--     and their changes go live straight away;
--   * their deceased direct ancestors: they can edit their details and photo;
--   * they approve other people's suggestions for that part of the tree.
-- Someone who married into the family can claim their own box and look after
-- their own children, but cannot add their own parents or other spouses, so no
-- second family tree grows from them. A claim of the box the invitation was
-- linked to is approved at once; any other box needs the person who sent
-- the invitation, or the admin, to approve it. One box per account and one
-- account per box. Adding parents, linking or unlinking
-- people, and removing people always need the admin. When two owners from
-- different lines both cover a person (for example two relatives who married
-- each other), changes to that person go to the admin. The admin can undo any
-- edit or addition from the Review page.

alter table public.profiles add column if not exists claimed_person_id uuid references public.people (id) on delete set null;
-- One box per account (one column) and one account per box (this index).
create unique index if not exists profiles_claimed_person_idx on public.profiles (claimed_person_id) where claimed_person_id is not null;

alter table public.change_requests add column if not exists before jsonb;
alter table public.change_requests drop constraint if exists change_requests_kind_check;
alter table public.change_requests add constraint change_requests_kind_check
  check (kind in ('add_person', 'edit_person', 'add_link', 'remove_link', 'set_photo', 'remove_photo', 'delete_person', 'claim_person'));
-- Only one claim waiting at a time per account, and per box.
create unique index if not exists change_requests_one_claim_each on public.change_requests (submitted_by)
  where kind = 'claim_person' and status = 'pending';
create unique index if not exists change_requests_one_claim_per_box on public.change_requests (target_person_id)
  where kind = 'claim_person' and status = 'pending';
alter table public.change_requests drop constraint if exists change_requests_status_check;
alter table public.change_requests add constraint change_requests_status_check
  check (status in ('pending', 'approved', 'rejected', 'undone'));

-- Someone with no parents in the tree whose spouse has parents in the tree.
create or replace function public._is_married_in(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from parent_child where child_id = p)
     and exists (select 1 from unions u
                  where p in (u.partner_a, u.partner_b)
                    and exists (select 1 from parent_child pc
                                 where pc.child_id = case when u.partner_a = p then u.partner_b else u.partner_a end));
$$;

-- The people a claimed person looks after: themselves, their descendants and
-- the descendants' spouses, plus their own spouses unless they married in.
create or replace function public._branch_of(c uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive down(id) as (
    select c
    union
    select pc.child_id from parent_child pc join down on pc.parent_id = down.id
  ),
  spouses as (
    select case when u.partner_a = d.id then u.partner_b else u.partner_a end as id
      from unions u join down d on d.id in (u.partner_a, u.partner_b)
     where d.id <> c or not public._is_married_in(c)
  )
  select id from down union select id from spouses;
$$;

-- Deceased direct ancestors of a claimed person (details and photo only).
create or replace function public._ancestors_of(c uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive up(id) as (
    select pc.parent_id from parent_child pc where pc.child_id = c
    union
    select pc.parent_id from parent_child pc join up on pc.child_id = up.id
  )
  select up.id from up join people pe on pe.id = up.id where pe.is_living = false;
$$;

-- Can user u manage changes to person p? scope 'branch' (add children or
-- spouses) or 'person' (edit details or photo, which also covers deceased
-- ancestors). Refused when an owner from another line also covers p.
create or replace function public._can_manage_person(u uuid, p uuid, scope text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  c uuid;
begin
  select claimed_person_id into c from profiles where id = u;
  if c is null or p is null then return false; end if;
  if not (p in (select public._branch_of(c))
          or (scope = 'person' and p in (select public._ancestors_of(c)))) then
    return false;
  end if;
  -- Another owner who also covers p, from a different line, means the admin decides.
  return not exists (
    select 1 from profiles o
     where o.id <> u and o.claimed_person_id is not null
       and (p in (select public._branch_of(o.claimed_person_id))
            or (scope = 'person' and p in (select public._ancestors_of(o.claimed_person_id))))
       and o.claimed_person_id not in (select public._branch_of(c))
       and c not in (select public._branch_of(o.claimed_person_id)));
end $$;

-- Claims follow the invitation: the box the inviter linked the invite to can
-- be claimed straight away; any other box needs the inviter (or the admin) to
-- approve the claim.
create or replace function public._inviter_of(u uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select i.invited_by from invites i join profiles pr on pr.email = i.email where pr.id = u;
$$;
create or replace function public._invited_box(u uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select i.person_id from invites i join profiles pr on pr.email = i.email where pr.id = u;
$$;
create or replace function public.can_approve_claim(u uuid, claimant uuid, box uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(u is not null and (public.is_admin()
    or u = public._inviter_of(claimant)
    or (u = claimant and box = public._invited_box(claimant))), false);
$$;

-- Can user u approve this change (their own or someone else's)?
create or replace function public.can_manage_change(u uuid, kind text, payload jsonb) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  l jsonb := payload -> 'link';
  x uuid;
begin
  if u is null then return false; end if;
  if kind in ('edit_person', 'set_photo', 'remove_photo') then
    return public._can_manage_person(u, (payload ->> 'person_id')::uuid, 'person');
  elsif kind = 'add_person' and l is not null then
    x := (l ->> 'of')::uuid;
    if l ->> 'as' = 'child' then
      return public._can_manage_person(u, x, 'branch')
         and (l ->> 'other_parent' is null or public._can_manage_person(u, (l ->> 'other_parent')::uuid, 'branch'));
    elsif l ->> 'as' = 'spouse' then
      -- Spouses are added to blood relatives only, never to someone who married in.
      return public._can_manage_person(u, x, 'branch') and not public._is_married_in(x)
         and exists (select 1 from parent_child where child_id = x);
    end if;
  end if;
  return false; -- parents, links, removals and claims stay with the admin
end $$;

-- The people this user looks after, for the site to label buttons.
-- edit_only = true for deceased ancestors (details and photo only).
create or replace function public.my_managed_people()
returns table (person_id uuid, edit_only boolean)
language sql stable security definer set search_path = public as $$
  with me as (select claimed_person_id c from profiles where id = auth.uid() and claimed_person_id is not null)
  select b, false from me, public._branch_of(me.c) b
  union
  select a, true from me, public._ancestors_of(me.c) a
   where a not in (select public._branch_of(me.c));
$$;

-- Who has claimed this box, for the person's card (signed-in family only).
create or replace function public.person_claimed_by(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(display_name, ''), split_part(email, '@', 1))
    from profiles where claimed_person_id = p and auth.uid() is not null;
$$;

-- A family member's name, so owners can see who sent a suggestion.
create or replace function public.member_name(u uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(display_name, ''), split_part(email, '@', 1))
    from profiles where id = u and auth.uid() is not null;
$$;
revoke execute on function public.member_name(uuid) from public, anon;
grant execute on function public.member_name(uuid) to authenticated;

-- Admin only: take away someone's "This is me" claim (they stop being a
-- branch admin; their account and changes stay).
create or replace function public.revoke_claim(u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can remove a branch admin'; end if;
  update profiles set claimed_person_id = null where id = u;
end $$;
revoke execute on function public.revoke_claim(uuid) from public, anon;
grant execute on function public.revoke_claim(uuid) to authenticated;

-- Snapshot of a person before a change, so the admin can undo it.
create or replace function public._snapshot(pid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('person', to_jsonb(pe) - 'id' - 'created_at' - 'generation' - 'birth_order' - 'photo_path' - 'photo_visibility',
                            'details', coalesce(to_jsonb(d) - 'person_id', '{}'::jsonb))
    from people pe left join person_details d on d.person_id = pe.id where pe.id = pid;
$$;

create or replace function public.approve_change_request(request_id uuid, note text default null, extra jsonb default '{}'::jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r public.change_requests;
  result uuid;
  snap jsonb;
begin
  select * into r from change_requests where id = request_id for update;
  if not found then raise exception 'Change request not found'; end if;
  if r.kind = 'claim_person' then
    if not public.can_approve_claim(auth.uid(), r.submitted_by, r.target_person_id) then
      raise exception 'Only the person who invited them, or the admin, can approve this claim';
    end if;
  elsif not (public.is_admin() or public.can_manage_change(auth.uid(), r.kind, r.payload)) then
    raise exception 'Only the admin or the owner of this part of the tree can approve this change';
  end if;
  if r.status <> 'pending' then raise exception 'This change was already %', r.status; end if;
  if r.kind = 'edit_person' then snap := public._snapshot((r.payload ->> 'person_id')::uuid); end if;
  if r.kind = 'claim_person' then
    if exists (select 1 from profiles where claimed_person_id = r.target_person_id and id <> r.submitted_by) then
      raise exception 'Someone else has already claimed this person';
    end if;
    if exists (select 1 from profiles where id = r.submitted_by and claimed_person_id is not null and claimed_person_id <> r.target_person_id) then
      raise exception 'This account has already claimed another person; each account can claim only one';
    end if;
    update profiles set claimed_person_id = r.target_person_id, person_id = r.target_person_id where id = r.submitted_by;
    result := r.target_person_id;
  else
    result := public._apply_change(r, coalesce(extra, '{}'::jsonb));
  end if;
  update change_requests
     set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = note,
         result_person_id = result, before = snap
   where id = request_id;
  return result;
end $$;

create or replace function public.reject_change_request(request_id uuid, note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.change_requests;
begin
  select * into r from change_requests where id = request_id;
  if not (public.is_admin()
          or (r.kind = 'claim_person' and coalesce(auth.uid() = public._inviter_of(r.submitted_by), false))
          or (r.kind <> 'claim_person' and public.can_manage_change(auth.uid(), r.kind, r.payload))) then
    raise exception 'Only the admin or the owner of this part of the tree can turn down this change';
  end if;
  update change_requests
     set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = note
   where id = request_id and status = 'pending';
  if not found then raise exception 'No pending change with that id'; end if;
end $$;

-- Admin only: undo an approved edit, addition or claim.
create or replace function public.undo_change_request(request_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.change_requests;
  pid uuid;
  p jsonb;
  d jsonb;
begin
  if not public.is_admin() then raise exception 'Only the admin can undo changes'; end if;
  select * into r from change_requests where id = request_id for update;
  if not found or r.status <> 'approved' then raise exception 'Only approved changes can be undone'; end if;
  if r.kind = 'edit_person' then
    if r.before is null then raise exception 'This change was made before undo was possible'; end if;
    pid := (r.payload ->> 'person_id')::uuid;
    p := r.before -> 'person';
    d := r.before -> 'details';
    -- Put back only the fields this change touched.
    update people set
      title       = case when r.payload -> 'person' ? 'title' then p ->> 'title' else title end,
      given_name  = case when r.payload -> 'person' ? 'given_name' then coalesce(p ->> 'given_name', given_name) else given_name end,
      surname     = case when r.payload -> 'person' ? 'surname' then p ->> 'surname' else surname end,
      other_names = case when r.payload -> 'person' ? 'other_names' then p ->> 'other_names' else other_names end,
      gender      = case when r.payload -> 'person' ? 'gender' then coalesce(p ->> 'gender', 'unknown') else gender end,
      is_living   = case when r.payload -> 'person' ? 'is_living' then (p ->> 'is_living')::boolean else is_living end
    where id = pid;
    update person_details set
      visibility  = case when r.payload -> 'details' ? 'visibility' then coalesce(d ->> 'visibility', visibility) else visibility end,
      birth_date  = case when r.payload -> 'details' ? 'birth_date' then d ->> 'birth_date' else birth_date end,
      birth_place = case when r.payload -> 'details' ? 'birth_place' then d ->> 'birth_place' else birth_place end,
      death_date  = case when r.payload -> 'details' ? 'death_date' then d ->> 'death_date' else death_date end,
      death_place = case when r.payload -> 'details' ? 'death_place' then d ->> 'death_place' else death_place end,
      profession  = case when r.payload -> 'details' ? 'profession' then d ->> 'profession' else profession end,
      notes       = case when r.payload -> 'details' ? 'notes' then d ->> 'notes' else notes end,
      sources     = case when r.payload -> 'details' ? 'sources' then d ->> 'sources' else sources end,
      uncertainty = case when r.payload -> 'details' ? 'uncertainty' then d ->> 'uncertainty' else uncertainty end
    where person_id = pid;
  elsif r.kind = 'add_person' then
    if exists (select 1 from parent_child where parent_id = r.result_person_id)
       or (select count(*) from unions where r.result_person_id in (partner_a, partner_b)) > 1 then
      raise exception 'Someone has since been added under this person; remove them first';
    end if;
    delete from people where id = r.result_person_id;
  elsif r.kind = 'claim_person' then
    update profiles set claimed_person_id = null where id = r.submitted_by and claimed_person_id = r.target_person_id;
  else
    raise exception 'This kind of change cannot be undone here';
  end if;
  update change_requests set status = 'undone', review_note = coalesce(review_note || ' · ', '') || 'Undone by admin' where id = request_id;
end $$;

revoke execute on function public._is_married_in(uuid) from public, anon, authenticated;
revoke execute on function public._branch_of(uuid) from public, anon, authenticated;
revoke execute on function public._ancestors_of(uuid) from public, anon, authenticated;
revoke execute on function public._can_manage_person(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public._snapshot(uuid) from public, anon, authenticated;
revoke execute on function public._inviter_of(uuid) from public, anon;
grant execute on function public._inviter_of(uuid) to authenticated; -- used by a row policy
revoke execute on function public._invited_box(uuid) from public, anon, authenticated;
revoke execute on function public.can_approve_claim(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_approve_claim(uuid, uuid, uuid) to authenticated;
revoke execute on function public.can_manage_change(uuid, text, jsonb) from public, anon;
revoke execute on function public.my_managed_people() from public, anon;
revoke execute on function public.person_claimed_by(uuid) from public, anon;
revoke execute on function public.approve_change_request(uuid, text, jsonb) from public, anon;
revoke execute on function public.reject_change_request(uuid, text) from public, anon;
revoke execute on function public.undo_change_request(uuid) from public, anon;
grant execute on function public.can_manage_change(uuid, text, jsonb) to authenticated;
grant execute on function public.my_managed_people() to authenticated;
grant execute on function public.person_claimed_by(uuid) to authenticated;
grant execute on function public.approve_change_request(uuid, text, jsonb) to authenticated;
grant execute on function public.reject_change_request(uuid, text) to authenticated;
grant execute on function public.undo_change_request(uuid) to authenticated;

-- Owners see the suggestions waiting for their part of the tree.
drop policy if exists "read own changes or admin" on public.change_requests;
create policy "read own changes or admin" on public.change_requests for select to authenticated
  using (submitted_by = auth.uid() or public.is_admin()
         or (status = 'pending' and public.can_manage_change(auth.uid(), kind, payload))
         or (status = 'pending' and kind = 'claim_person' and public._inviter_of(submitted_by) = auth.uid()));

-- Photos: owners can read the photos waiting for their part of the tree,
-- put approved photos in place, and tidy up the old ones.
drop policy if exists "uploader or admin reads pending photos" on storage.objects;
create policy "uploader or admin reads pending photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos-pending' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()
         or exists (select 1 from public.change_requests cr
                     where cr.kind = 'set_photo' and cr.payload ->> 'path' = name
                       and public.can_manage_change(auth.uid(), cr.kind, cr.payload))));
drop policy if exists "admin deletes pending photos" on storage.objects;
create policy "admin deletes pending photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos-pending' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()
         or exists (select 1 from public.change_requests cr
                     where cr.kind = 'set_photo' and cr.payload ->> 'path' = name
                       and public.can_manage_change(auth.uid(), cr.kind, cr.payload))));
drop policy if exists "owners manage their branch photos" on storage.objects;
create policy "owners manage their branch photos" on storage.objects for all to authenticated
  using (bucket_id in ('photos-public', 'photos-branch')
         and (storage.foldername(name))[1] in (select m.person_id::text from public.my_managed_people() m))
  with check (bucket_id in ('photos-public', 'photos-branch')
         and (storage.foldername(name))[1] in (select m.person_id::text from public.my_managed_people() m));

-- The "Added and updated by" list also shows who claimed the box.
create or replace function public.person_history(p uuid)
returns table (kind text, summary text, by_name text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select cr.kind, cr.summary,
         coalesce(nullif(pr.display_name, ''), split_part(pr.email, '@', 1), 'a family member'),
         coalesce(cr.reviewed_at, cr.submitted_at)
    from change_requests cr
    left join profiles pr on pr.id = cr.submitted_by
   where cr.status = 'approved'
     and auth.uid() is not null
     and (cr.result_person_id = p
          or (cr.result_person_id is null and (cr.target_person_id = p or cr.payload->>'person_id' = p::text)))
   order by 4;
$$;
revoke all on function public.person_history(uuid) from public, anon;
grant execute on function public.person_history(uuid) to authenticated;

-- ---------------------------------------------------------------- no birth family for married-in spouses
-- Someone who married into the family: nobody but the admin can add their
-- parents, and so their brothers and sisters, to the tree. This applies to
-- suggestions as well as to branch admins' own changes.

create or replace function public._no_married_in_family() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l jsonb := new.payload -> 'link';
begin
  if public.is_admin() then return new; end if;
  if (new.kind = 'add_person' and l ->> 'as' = 'parent' and public._is_married_in((l ->> 'of')::uuid))
     or (new.kind = 'add_link' and new.payload ->> 'type' = 'parent_child'
         and public._is_married_in((new.payload ->> 'child_id')::uuid)) then
    raise exception 'The parents, brothers and sisters of someone who married into the family are not added to this tree. Please ask the admin if this is needed.';
  end if;
  return new;
end $$;

drop trigger if exists no_married_in_family on public.change_requests;
create trigger no_married_in_family before insert on public.change_requests
  for each row execute function public._no_married_in_family();

-- Only the admin can remove people or relationships (not even as a suggestion).
create or replace function public._admin_only_removals() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('delete_person', 'remove_link') and not public.is_admin() then
    raise exception 'Only the admin can remove people or relationships from the tree. Please ask the admin if something needs to be removed.';
  end if;
  return new;
end $$;

drop trigger if exists admin_only_removals on public.change_requests;
create trigger admin_only_removals before insert on public.change_requests
  for each row execute function public._admin_only_removals();

-- Member visits (admin-only analytics).
create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  view text not null check (length(view) <= 40),       -- tree, outline, dashboard, help…
  person_id uuid references public.people (id) on delete set null
);
create index if not exists page_views_user_idx on public.page_views (user_id, viewed_at desc);
create index if not exists page_views_time_idx on public.page_views (viewed_at desc);

alter table public.page_views enable row level security;

drop policy if exists "members add own views" on public.page_views;
create policy "members add own views" on public.page_views for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "admin reads views" on public.page_views;
create policy "admin reads views" on public.page_views for select to authenticated
  using (public.is_admin());
drop policy if exists "admin clears views" on public.page_views;
create policy "admin clears views" on public.page_views for delete to authenticated
  using (public.is_admin());

grant insert on public.page_views to authenticated;
grant select, delete on public.page_views to authenticated;

-- Keep the table small: drop rows older than 400 days now and then.
create or replace function public._trim_page_views() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.01 then
    delete from public.page_views where viewed_at < now() - interval '400 days';
  end if;
  return null;
end $$;
drop trigger if exists trim_page_views on public.page_views;
create trigger trim_page_views after insert on public.page_views
  for each statement execute function public._trim_page_views();

-- Members the admin removed (login blocked, restorable). See functions/remove-member.
create table if not exists public.removed_members (
  email text primary key,
  user_id uuid,
  snapshot jsonb not null,          -- the invite and profile rows as they were
  removed_by uuid references auth.users (id) on delete set null,
  removed_at timestamptz not null default now()
);
alter table public.removed_members enable row level security;
drop policy if exists "admin reads removed members" on public.removed_members;
create policy "admin reads removed members" on public.removed_members for select to authenticated
  using (public.is_admin());
-- Writes happen only in the edge function (service role).

-- ---------------------------------------------------------------- library
-- The family Library: links to videos, articles and other writing about the
-- Jaggis of Chakwal. Any family member can suggest a link; it shows once the
-- admin approves it. A link can be tagged with people in the tree, so it also
-- shows on their card.
create table if not exists public.library_links (
  id uuid primary key default gen_random_uuid(),
  url text not null check (url ~* '^https?://[^[:space:]]+$' and length(url) <= 2000),
  title text not null check (length(trim(title)) between 1 and 200),
  source text check (source is null or length(source) <= 120),        -- e.g. YouTube, Dawn newspaper
  note text check (note is null or length(note) <= 2000),             -- why it matters to the family
  topic text not null default 'Other' check (length(trim(topic)) between 1 and 60),
  person_ids uuid[] not null default '{}',                            -- people in the tree it is about
  image_url text check (image_url is null or (image_url ~* '^https://[^[:space:]]+$' and length(image_url) <= 2000)),
  visibility text not null default 'public' check (visibility in ('public', 'family')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  submitted_by uuid default auth.uid() references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 1000)
);
-- The same link can't be in the Library (or waiting) twice.
create unique index if not exists library_links_url_once on public.library_links (lower(url)) where status <> 'declined';

-- Who decided, and when, is filled in by the database, not by the browser.
create or replace function public._library_review_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.submitted_by := coalesce(auth.uid(), new.submitted_by);
    new.submitted_at := now();
    if public.is_admin() then new.status := 'approved'; end if;  -- the admin's own links go live at once
    new.reviewed_by := case when new.status = 'pending' then null else auth.uid() end;
    new.reviewed_at := case when new.status = 'pending' then null else now() end;
  elsif new.status is distinct from old.status then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists library_review_stamp on public.library_links;
create trigger library_review_stamp before insert or update on public.library_links
  for each row execute function public._library_review_stamp();

alter table public.library_links enable row level security;
grant select on public.library_links to anon, authenticated;
grant insert, update, delete on public.library_links to authenticated;

-- Everyone (signed in or not) sees approved public links.
-- The Library is for signed-in family members only (Sunil, 24 Nov 2026):
-- no policy lets a visitor read a row, so visitors see no links and no album photos.
drop policy if exists "anyone reads public library links" on public.library_links;
-- Family members also see family-only links and their own suggestions; the admin sees everything.
drop policy if exists "family reads library links" on public.library_links;
create policy "family reads library links" on public.library_links for select to authenticated
  using (public.is_admin() or (exists (select 1 from public.profiles where id = auth.uid())
         and (status = 'approved' or submitted_by = auth.uid())));
-- Members suggest (it waits for approval); the admin adds straight away.
drop policy if exists "family suggests library links" on public.library_links;
create policy "family suggests library links" on public.library_links for insert to authenticated
  with check (public.is_admin() or (exists (select 1 from public.profiles where id = auth.uid()) and status = 'pending'));
-- Who may edit: see "admin or the sender edits library links" with the group photos below.
-- The admin can remove any link; members can withdraw their own while it waits.
drop policy if exists "remove library links" on public.library_links;
create policy "remove library links" on public.library_links for delete to authenticated
  using (public.is_admin() or (submitted_by = auth.uid() and status = 'pending'));

-- ---------------------------------------------------------------- group photos in the library
-- A group photo used on the Faces page can be kept in the Library's Family Album (24 Nov 2026).
-- It is a Library item of kind 'photo': the picture is in the private bucket
-- library-photos (folder = the item's id), and faces holds the tagged faces as
-- [{person_id, x, y, w, h}] with x, y, w, h as fractions of the picture, so a
-- name can show over each face. person_ids lists the same people, so the photo
-- also shows under "In the Library" on their cards. Photos are for signed-in
-- family members only, never public. Members' photos wait for approval like links.
alter table public.library_links add column if not exists kind text not null default 'link';
alter table public.library_links add column if not exists photo_path text;
alter table public.library_links add column if not exists faces jsonb not null default '[]'::jsonb;
alter table public.library_links alter column url drop not null;
-- The Family Album page for each photo: where and when it was taken (as the family
-- remembers it, e.g. "Delhi" and "December 2019"), and the name of who added it.
alter table public.library_links add column if not exists taken_where text check (taken_where is null or length(taken_where) <= 120);
alter table public.library_links add column if not exists taken_when text check (taken_when is null or length(taken_when) <= 60);
alter table public.library_links add column if not exists added_by_name text check (added_by_name is null or length(added_by_name) <= 120);
alter table public.library_links drop constraint if exists library_links_kind_ok;
alter table public.library_links add constraint library_links_kind_ok check (
  (kind = 'link' and url is not null and photo_path is null)
  or (kind = 'photo' and url is null and visibility = 'family'
      and photo_path = id::text || '/photo.jpg'
      and jsonb_typeof(faces) = 'array' and jsonb_array_length(faces) <= 100));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('library-photos', 'library-photos', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;
-- The person who added the photo (or the admin) puts the picture in its folder.
drop policy if exists "add library photos" on storage.objects;
create policy "add library photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'library-photos' and exists (
    select 1 from public.library_links l where l.id::text = (storage.foldername(name))[1]
      and l.kind = 'photo' and (public.is_admin() or l.submitted_by = auth.uid())));
-- Family members see approved photos; the sender sees theirs while it waits; the admin sees all.
drop policy if exists "family sees library photos" on storage.objects;
create policy "family sees library photos" on storage.objects for select to authenticated
  using (bucket_id = 'library-photos' and exists (
    select 1 from public.library_links l where l.id::text = (storage.foldername(name))[1]
      and (public.is_admin() or l.submitted_by = auth.uid()
           or (l.status = 'approved' and exists (select 1 from public.profiles where id = auth.uid())))));
-- Removed with the Library item: by the admin, or by the sender while it waits.
drop policy if exists "remove library photos" on storage.objects;
create policy "remove library photos" on storage.objects for delete to authenticated
  using (bucket_id = 'library-photos' and (public.is_admin() or exists (
    select 1 from public.library_links l where l.id::text = (storage.foldername(name))[1]
      and l.submitted_by = auth.uid() and l.status = 'pending')));

-- The admin edits any link or photo. The family member who added a photo to the
-- Family Album may also edit it (Sunil, 25 Nov 2026): its title, topic, words,
-- where and when, and the names on its faces. Only the admin approves, declines
-- or changes anything else (checked by _library_own_edit_guard below).
drop policy if exists "admin edits library links" on public.library_links;
drop policy if exists "admin or the sender edits library links" on public.library_links;
create policy "admin or the sender edits library links" on public.library_links for update to authenticated
  using (public.is_admin() or (kind = 'photo' and submitted_by = auth.uid() and exists (select 1 from public.profiles where id = auth.uid())))
  with check (public.is_admin() or (kind = 'photo' and submitted_by = auth.uid()));
create or replace function public._library_own_edit_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  mine constant text[] := array['title', 'topic', 'note', 'taken_where', 'taken_when', 'faces', 'person_ids'];
begin
  -- The admin, and our own functions (which don't run as a signed-in member), change anything.
  if current_user <> 'authenticated' or public.is_admin() then return new; end if;
  if (to_jsonb(new) - mine) is distinct from (to_jsonb(old) - mine) then
    raise exception 'Only the admin can change that.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists library_own_edit_guard on public.library_links;
create trigger library_own_edit_guard before update on public.library_links
  for each row execute function public._library_own_edit_guard();

-- ---------------------------------------------------------------- library documents
-- Documents in the family Library (29 Nov 2026): PDFs, Word files, or photos of
-- pages made into one PDF. They wait for approval like links; members only.
-- A document is a Library item of kind 'document'. The file is in the private
-- bucket library-docs, in a folder named after the item's id:
--   <id>/document.pdf (or .docx / .doc), plus <id>/cover.jpg, a picture of the
--   first page for the Library card (none for Word files).
-- file_name is the name it had on the sender's computer, used for Download.
alter table public.library_links add column if not exists file_path text;
alter table public.library_links add column if not exists cover_path text;
alter table public.library_links add column if not exists file_name text check (file_name is null or length(file_name) <= 200);
alter table public.library_links add column if not exists file_type text check (file_type is null or file_type in ('pdf', 'docx', 'doc'));
alter table public.library_links add column if not exists file_size bigint check (file_size is null or file_size between 1 and 26214400);
alter table public.library_links add column if not exists page_count int check (page_count is null or page_count between 1 and 2000);
alter table public.library_links drop constraint if exists library_links_kind_ok;
alter table public.library_links add constraint library_links_kind_ok check (
  (kind = 'link' and url is not null and photo_path is null and file_path is null)
  or (kind = 'photo' and url is null and visibility = 'family' and file_path is null
      and photo_path = id::text || '/photo.jpg'
      and jsonb_typeof(faces) = 'array' and jsonb_array_length(faces) <= 100)
  or (kind = 'document' and url is null and photo_path is null and visibility = 'family'
      and file_type is not null and file_path = id::text || '/document.' || file_type
      and (cover_path is null or cover_path = id::text || '/cover.jpg')));

-- Up to 25 MB a file: PDF, Word, and the JPEG picture of the first page.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('library-docs', 'library-docs', false, 26214400, array['application/pdf', 'application/msword',
   'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg'])
on conflict (id) do nothing;
-- The person who sent the document (or the admin) puts the file in its folder.
drop policy if exists "add library documents" on storage.objects;
create policy "add library documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'library-docs' and exists (
    select 1 from public.library_links l where l.id::text = (storage.foldername(name))[1]
      and l.kind = 'document' and name in (l.file_path, l.cover_path)
      and (public.is_admin() or l.submitted_by = auth.uid())));
-- Family members open approved documents; the sender sees theirs while it waits; the admin sees all.
drop policy if exists "family reads library documents" on storage.objects;
create policy "family reads library documents" on storage.objects for select to authenticated
  using (bucket_id = 'library-docs' and exists (
    select 1 from public.library_links l where l.id::text = (storage.foldername(name))[1]
      and (public.is_admin() or l.submitted_by = auth.uid()
           or (l.status = 'approved' and exists (select 1 from public.profiles where id = auth.uid())))));
-- Removed with the Library item: by the admin, or by the sender while it waits.
drop policy if exists "remove library documents" on storage.objects;
create policy "remove library documents" on storage.objects for delete to authenticated
  using (bucket_id = 'library-docs' and (public.is_admin() or exists (
    select 1 from public.library_links l where l.id::text = (storage.foldername(name))[1]
      and l.submitted_by = auth.uid() and l.status = 'pending')));

-- ---------------------------------------------------------------- family book drafts
-- Books made with the family book maker (#/book). Admins only while it is
-- being tested. A draft holds the book's settings (design, size, where it
-- starts) and the admin's changes on top of the tree (text, photos, added,
-- moved and hidden pages) as one JSON document. The tree itself is never
-- changed by a book.
create table if not exists public.book_drafts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 200),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 2000000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Who last changed a book, and when, is filled in by the database.
create or replace function public._book_drafts_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists book_drafts_stamp on public.book_drafts;
create trigger book_drafts_stamp before insert or update on public.book_drafts
  for each row execute function public._book_drafts_stamp();

alter table public.book_drafts enable row level security;
revoke all on public.book_drafts from anon;
grant select, insert, update, delete on public.book_drafts to authenticated;
drop policy if exists "admin manages book drafts" on public.book_drafts;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin manages book drafts" on public.book_drafts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Photos uploaded for a book (large print scans, up to 15 MB). Private: only
-- admins can see or add them, and they never show on the website.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('book-photos', 'book-photos', false, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "admin manages book photos" on storage.objects;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin manages book photos" on storage.objects for all to authenticated
  using (bucket_id = 'book-photos' and public.is_admin())
  with check (bucket_id = 'book-photos' and public.is_admin());

-- ---------------------------------------------------------------- AI helper (pilot)
-- "Ask the family tree" and "Find more about this person" (#/ai). Admins
-- only while it is being tested. The AI itself runs in the edge functions
-- ask-tree and research-person, which hold the Claude API key; the browser
-- never sees it. Nothing the AI finds changes the tree: findings wait here
-- until an admin uses them (through the usual edit form) or declines them.

-- One row of settings: the daily spending limit and which Claude model to use.
create table if not exists public.ai_settings (
  id int primary key default 1 check (id = 1),
  daily_cap_usd numeric(8, 2) not null default 2.00 check (daily_cap_usd between 0 and 100),
  -- model answers "Ask the family tree"; research_model does the web research.
  model text not null default 'claude-haiku-5-5'
    check (model in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')),
  research_model text not null default 'claude-haiku-5-5'
    constraint ai_settings_research_model_check
    check (research_model in ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.ai_settings (id) values (1) on conflict (id) do nothing;

create or replace function public._ai_settings_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.id := 1;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ai_settings_stamp on public.ai_settings;
create trigger ai_settings_stamp before update on public.ai_settings
  for each row execute function public._ai_settings_stamp();

alter table public.ai_settings enable row level security;
revoke all on public.ai_settings from anon;
grant select, update on public.ai_settings to authenticated;
drop policy if exists "admin reads ai settings" on public.ai_settings;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin reads ai settings" on public.ai_settings for select to authenticated
  using (public.is_admin());
drop policy if exists "admin changes ai settings" on public.ai_settings;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin changes ai settings" on public.ai_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Every AI call and what it cost (written by the edge functions only), so
-- the daily limit can be kept and the admin can see the spending.
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('ask', 'research')),
  person_id uuid references public.people (id) on delete set null,
  model text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  web_searches int not null default 0,
  cost_usd numeric(10, 4) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_created_idx on public.ai_usage (created_at);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon;
revoke insert, update, delete on public.ai_usage from authenticated;
grant select on public.ai_usage to authenticated;
drop policy if exists "admin reads ai usage" on public.ai_usage;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin reads ai usage" on public.ai_usage for select to authenticated
  using (public.is_admin());

-- What a web search found about a person who has passed away. `request` is
-- exactly what was sent out for the search (so the admin can check that no
-- living person's details left the site); `result` holds the summary,
-- confidence, source links and suggested details.
create table if not exists public.ai_findings (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  status text not null default 'running'
    check (status in ('running', 'pending', 'used', 'declined', 'failed')),
  request jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  cost_usd numeric(10, 4) not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 1000)
);
create index if not exists ai_findings_person_idx on public.ai_findings (person_id, created_at desc);

-- Who used or declined a finding, and when, is filled in by the database.
create or replace function public._ai_findings_review_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('used', 'declined') then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists ai_findings_review_stamp on public.ai_findings;
create trigger ai_findings_review_stamp before update on public.ai_findings
  for each row execute function public._ai_findings_review_stamp();

alter table public.ai_findings enable row level security;
revoke all on public.ai_findings from anon;
revoke insert on public.ai_findings from authenticated;
grant select, update, delete on public.ai_findings to authenticated;
drop policy if exists "admin reads ai findings" on public.ai_findings;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin reads ai findings" on public.ai_findings for select to authenticated
  using (public.is_admin());
drop policy if exists "admin reviews ai findings" on public.ai_findings;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin reviews ai findings" on public.ai_findings for update to authenticated
  using (public.is_admin()) with check (public.is_admin() and status in ('pending', 'used', 'declined'));
drop policy if exists "admin removes ai findings" on public.ai_findings;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin removes ai findings" on public.ai_findings for delete to authenticated
  using (public.is_admin());

-- Sharing a book by a secret link (read-only copy): see updates/2026-11-21-book-share-links.sql.
create table if not exists public.book_shares (
  token uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_drafts(id) on delete cascade,
  title text not null,
  snapshot jsonb not null,           -- { settings, pages: [html, ...] }
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists book_shares_book on public.book_shares (book_id);
alter table public.book_shares enable row level security;
revoke all on public.book_shares from anon;
grant select, insert, update, delete on public.book_shares to authenticated;
drop policy if exists "admin manages book shares" on public.book_shares;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin manages book shares" on public.book_shares for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Opening a shared copy by its token: the only way in for everyone else.
create or replace function public.shared_book(t uuid)
returns table (title text, snapshot jsonb, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.title, s.snapshot, s.updated_at from public.book_shares s where s.token = t;
$$;
revoke all on function public.shared_book(uuid) from public;
grant execute on function public.shared_book(uuid) to anon, authenticated;

-- Photos in a shared copy (stored as <token>/<file>). The bucket serves a
-- photo to anyone with its exact address, which only the copy holds; only
-- admins can add, list or delete them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('book-shared', 'book-shared', true, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;
drop policy if exists "admin manages shared book photos" on storage.objects;
-- Replaced by a Senior Admins only policy in "senior admins" at the end of this file.
create policy "admin manages shared book photos" on storage.objects for all to authenticated
  using (bucket_id = 'book-shared' and public.is_admin())
  with check (bucket_id = 'book-shared' and public.is_admin());

-- ---------------------------------------------------------------- blessings

-- Admin adjustments: extra blessings (or a correction) with a reason.
create table if not exists public.blessing_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  points int not null check (points between -500 and 500 and points <> 0),
  reason text not null check (length(trim(reason)) > 0),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.blessing_adjustments enable row level security;
drop policy if exists "admin manages blessing adjustments" on public.blessing_adjustments;
create policy "admin manages blessing adjustments" on public.blessing_adjustments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Points for the details in a change (before the generation multiplier):
-- a story (notes) 5, years, places,
-- profession and sources 2, anything else 1. Empty values and privacy count 0.
create or replace function public._detail_blessings(j jsonb) returns int
language sql immutable set search_path = public as $$
  select coalesce(sum(case
      when e.value is null or trim(e.value) = '' then 0
      when e.key = 'notes' then 5
      when e.key in ('birth_date', 'death_date', 'birth_place', 'death_place', 'profession', 'sources') then 2
      else 1 end), 0)::int
  from jsonb_each_text(case when jsonb_typeof(j) = 'object' then j else '{}'::jsonb end) e
  where e.key <> 'visibility';
$$;

-- Every blessing earned by every current member (removed members left out).
-- Any signed-in family member may read it: it powers the Blessings page.
--   kind: add_person | edit_person | set_photo | add_link | claim | invite | library | adjust
--   story: the change added a story (counts toward the Storyteller badge)
create or replace function public.blessings_ledger()
returns table (user_id uuid, name text, person_id uuid, role text, at timestamptz, points int, kind text, story boolean, reason text)
language sql stable security definer set search_path = public as $$
  with members as (
    select p.id, coalesce(nullif(p.display_name, ''), split_part(p.email, '@', 1)) as name,
           p.claimed_person_id, p.role, p.email, p.created_at
      from profiles p
     where auth.uid() is not null
       and not exists (select 1 from removed_members r where r.email = lower(p.email))
  ), rows as (
    select c.submitted_by as user_id, coalesce(c.reviewed_at, c.submitted_at) as at,
           -- Details about the early generations are rarest, so they count more:
           -- x5 for Generation 1, x4 for 2, x3 for 3, x2 for 4.
           (select case pp.generation when 1 then 5 when 2 then 4 when 3 then 3 when 4 then 2 else 1 end
              from (select 1) one left join people pp on pp.id = coalesce((c.payload ->> 'person_id')::uuid, c.result_person_id, c.target_person_id))
           * case c.kind
             when 'add_person' then 5 + public._detail_blessings(c.payload -> 'details')
             when 'edit_person' then public._detail_blessings(c.payload -> 'details')
               + (select count(*)::int from jsonb_object_keys(case when jsonb_typeof(c.payload -> 'person') = 'object' then c.payload -> 'person' else '{}'::jsonb end))
             when 'set_photo' then case when c.summary ilike 'Re-centered%' then 1 else 5 end
             when 'add_link' then 3
           end as points,
           c.kind,
           coalesce(nullif(trim(c.payload -> 'details' ->> 'notes'), ''), '') <> '' as story,
           coalesce(c.summary, c.kind) as reason
      from change_requests c
     where c.status = 'approved' and c.kind in ('add_person', 'edit_person', 'set_photo', 'add_link')
    union all
    select m.id, coalesce((select max(c.reviewed_at) from change_requests c
                            where c.submitted_by = m.id and c.kind = 'claim_person' and c.status = 'approved'), m.created_at),
           5, 'claim', false, 'Claimed their own box'
      from members m where m.claimed_person_id is not null
    union all
    select i.invited_by, i.accepted_at, 10, 'invite', false,
           'Invited ' || coalesce(nullif(i.display_name, ''), 'a relative') || ', who signed in'
      from invites i join members m on m.id = i.invited_by
     where i.accepted_at is not null and lower(i.email) <> lower(m.email)
    union all
    -- A suggested Library link the admin approved: 3 blessings.
    select l.submitted_by, coalesce(l.reviewed_at, l.submitted_at), 3, 'library', false, 'Library link: ' || l.title
      from library_links l where l.status = 'approved' and l.submitted_by is not null
    union all
    select a.user_id, a.created_at, a.points, 'adjust', false, a.reason
      from blessing_adjustments a
  )
  select m.id, m.name, m.claimed_person_id, m.role, r.at, r.points, r.kind, r.story, r.reason
    from rows r join members m on m.id = r.user_id
   where r.points <> 0;
$$;
revoke all on function public.blessings_ledger() from public, anon;
grant execute on function public.blessings_ledger() to authenticated;

-- ---------------------------------------------------------------- not duplicates
create table if not exists public.not_duplicates (
  person_a uuid not null references public.people (id) on delete cascade,
  person_b uuid not null references public.people (id) on delete cascade,
  marked_by uuid default auth.uid() references auth.users (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (person_a, person_b),
  check (person_a < person_b)
);

alter table public.not_duplicates enable row level security;

drop policy if exists "family reads not-duplicates" on public.not_duplicates;
create policy "family reads not-duplicates" on public.not_duplicates for select to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid()));
drop policy if exists "admin manages not-duplicates" on public.not_duplicates;
create policy "admin manages not-duplicates" on public.not_duplicates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- private marriage dates and adoption labels
-- Marriage dates/notes and adoption labels follow the details rule; the site
-- reads them through union_details() and parent_link_details().
-- Visitors and members may read only the harmless columns directly.
revoke select on public.unions from anon, authenticated;
grant select (id, partner_a, partner_b, status, sort_order) on public.unions to anon, authenticated;
revoke select on public.parent_child from anon, authenticated;
grant select (id, parent_id, child_id, confidence) on public.parent_child to anon, authenticated;

-- Marriage dates and notes the caller may see.
create or replace function public.union_details()
returns table (id uuid, start_date text, end_date text, note text)
language sql stable security definer set search_path = public as $$
  select u.id, u.start_date, u.end_date, u.note
    from unions u
    join people a on a.id = u.partner_a
    join people b on b.id = u.partner_b
   where (a.is_living is false and b.is_living is false)
      or public.is_admin()
      or u.partner_a in (select public.my_visible_people())
      or u.partner_b in (select public.my_visible_people());
$$;
revoke all on function public.union_details() from public;
grant execute on function public.union_details() to anon, authenticated;

-- Kind (biological / adoptive / step / foster) and notes of parent links.
-- Visitors get them only for children who have passed away.
create or replace function public.parent_link_details()
returns table (id uuid, kind text, note text)
language sql stable security definer set search_path = public as $$
  select l.id, l.kind, l.note
    from parent_child l
    join people c on c.id = l.child_id
   where c.is_living is false
      or exists (select 1 from profiles where profiles.id = auth.uid());
$$;
revoke all on function public.parent_link_details() from public;
grant execute on function public.parent_link_details() to anon, authenticated;

-- ---------------------------------------------------------------- hide maiden names from visitors
create or replace function public._married_last_name(other text, maiden text, given text)
returns text language sql immutable set search_path = public as $$
  -- Last word of "Married last name / other names", ignoring (notes). Nothing
  -- when it ends in "?" (married name not known), or when that word is her
  -- maiden name or part of her first name.
  select case
           when w is null or c ~ '\?$' or lower(w) = lower(coalesce(maiden, ''))
                or lower(w) = any (string_to_array(lower(coalesce(given, '')), ' ')) then null
           when w = lower(w) then initcap(w)
           else w
         end
    from (select trim(regexp_replace(coalesce(other, ''), '\([^)]*\)', '', 'g')) as c) a
    cross join lateral (select (regexp_match(a.c, '([^\s?]+)$'))[1] as w) b;
$$;
revoke all on function public._married_last_name(text, text, text) from public, anon, authenticated;

create or replace function public.public_names()
returns table (id uuid, surname text, other_names text)
language sql stable security definer set search_path = public as $$
  select p.id,
         case when m.married then public._married_last_name(p.other_names, p.surname, p.given_name) else p.surname end,
         case when m.married then null else p.other_names end
    from people p
    cross join lateral (
      select p.gender is distinct from 'male'
             and exists (select 1 from unions u where p.id in (u.partner_a, u.partner_b)) as married
    ) m;
$$;
revoke all on function public.public_names() from public;
grant execute on function public.public_names() to anon, authenticated;

revoke select on public.people from anon;
grant select (id, title, given_name, gender, generation, birth_order, is_living, photo_path, photo_visibility, created_at, updated_at)
  on public.people to anon;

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
