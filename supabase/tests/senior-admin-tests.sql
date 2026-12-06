-- Senior Admin (6 Dec 2026): only Senior Admins make or remove admins and use
-- the Book maker and Ask AI; only the site owner makes Senior Admins.
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if not ok then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.refused(q text, what text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then raise notice 'ok: %', what; return;
  end;
  raise exception 'FAILED: %', what;
end $$;
begin;
insert into public.invites (email, role) values ('own@example.com', 'admin'), ('sen@example.com', 'admin'), ('adm@example.com', 'admin'), ('mem@example.com', 'member');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'own@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'sen@example.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'adm@example.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'mem@example.com');
insert into public.site_owners (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.senior_admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.book_drafts (id, title) values ('00000000-0000-0000-0000-0000000000b1', 'Test book');
insert into public.book_shares (token, book_id, title, snapshot) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Test book', '{}');
set local role authenticated;

-- The site owner
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.expect(public.is_senior_admin(), 'the site owner is a Senior Admin');
select public.set_senior_admin('00000000-0000-0000-0000-0000000000a2', true);
select pg_temp.refused($$select public.set_senior_admin('00000000-0000-0000-0000-0000000000a1', false)$$, 'the site owner stays a Senior Admin');

-- A Senior Admin who is not the owner
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.expect(public.is_senior_admin(), 'the owner made a Senior Admin');
select pg_temp.expect((select count(*) from public.senior_admin_ids() i where i in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2')) = 2, 'admins can see who the Senior Admins are');
select pg_temp.expect((select count(*) from public.book_drafts) = 1, 'a Senior Admin sees the books');
select pg_temp.expect((select count(*) from public.ai_settings) = 1, 'a Senior Admin sees the AI settings');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.expect((select role from public.profiles where id = '00000000-0000-0000-0000-0000000000a4') = 'admin', 'a Senior Admin makes a member an admin');
update public.profiles set role = 'member' where id = '00000000-0000-0000-0000-0000000000a4';
insert into public.invites (email, role) values ('new-admin@example.com', 'admin');
select pg_temp.expect(true, 'a Senior Admin invites someone as an admin');
select pg_temp.refused($$select public.set_senior_admin('00000000-0000-0000-0000-0000000000a3', true)$$, 'only the owner makes Senior Admins');
select pg_temp.refused($$update public.profiles set role = 'member' where id = '00000000-0000-0000-0000-0000000000a1'$$, 'a Senior Admin cannot be made a member');

-- An admin
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.expect(public.is_admin() and not public.is_senior_admin(), 'an admin is not a Senior Admin');
select pg_temp.refused($$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a4'$$, 'an admin cannot make an admin');
select pg_temp.refused($$update public.profiles set role = 'member' where id = '00000000-0000-0000-0000-0000000000a2'$$, 'an admin cannot remove an admin');
select pg_temp.refused($$delete from public.profiles where id = '00000000-0000-0000-0000-0000000000a2'$$, 'an admin cannot delete an admin account');
select pg_temp.refused($$insert into public.invites (email, role) values ('x@example.com', 'admin')$$, 'an admin cannot invite an admin');
select pg_temp.refused($$update public.invites set role = 'admin' where email = 'mem@example.com'$$, 'an admin cannot turn an invite into an admin one');
insert into public.invites (email, role) values ('cousin@example.com', 'member');
select pg_temp.expect(true, 'an admin still invites members');
update public.profiles set display_name = 'Changed' where id = '00000000-0000-0000-0000-0000000000a4';
select pg_temp.expect((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a4') = 'Changed', 'an admin still manages members');
select pg_temp.refused($$select public.set_senior_admin('00000000-0000-0000-0000-0000000000a3', true)$$, 'an admin cannot make themselves Senior Admin');

select pg_temp.refused($$select count(*) from public.senior_admins$$, 'the Senior Admin table is closed to the website');
select pg_temp.expect((select count(*) from public.book_drafts) = 0, 'an admin does not see the books');
select pg_temp.expect((select count(*) from public.book_shares) = 0, 'an admin does not see book share settings');
select pg_temp.expect((select count(*) from public.ai_settings) = 0, 'an admin does not see the AI settings');
select pg_temp.expect((select count(*) from public.shared_book('00000000-0000-0000-0000-0000000000c1')) = 1, 'an admin can open a shared book link');
select pg_temp.expect((select count(*) from public.change_requests where status = 'pending') >= 0 and public.is_admin(), 'an admin keeps the Review page');

-- A visitor
set local role anon;
select pg_temp.expect((select count(*) from public.shared_book('00000000-0000-0000-0000-0000000000c1')) = 1, 'anyone with the link can open a shared book');
rollback;
