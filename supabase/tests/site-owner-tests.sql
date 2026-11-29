-- The site owner's Storage page (29 Nov 2026): only the owner gets the numbers,
-- admins and members get nothing, and no one can make themselves owner.
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if not ok then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
begin;
insert into public.invites (email, role) values ('owner@example.com', 'admin'), ('admin2@example.com', 'admin'), ('member2@example.com', 'member');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'admin2@example.com'),
  ('00000000-0000-0000-0000-0000000000f3', 'member2@example.com');
insert into public.site_owners (user_id) values ('00000000-0000-0000-0000-0000000000f1');
delete from storage.objects; -- start empty, inside this test only
insert into storage.objects (bucket_id, name, metadata) values
  ('photos-public', 'a.jpg', '{"size": 300000}'), ('photos-branch', 'b.jpg', '{"size": 200000}'), ('library-photos', 'c/photo.jpg', '{"size": 2500000}');
grant select, insert, update, delete on public.site_owners to authenticated; -- even with table rights, row security keeps it shut
set local role authenticated;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.expect(public.is_site_owner(), 'the owner is the owner');
select pg_temp.expect((public.owner_storage_report() ->> 'files_bytes')::bigint = 3000000, 'the owner sees how much space files use');
select pg_temp.expect((public.owner_storage_report() ->> 'files_count')::int = 3, 'the owner sees how many files there are');
select pg_temp.expect((public.owner_storage_report() ->> 'db_bytes')::bigint > 0, 'the owner sees the database size');
select pg_temp.expect((public.owner_storage_report() -> 'biggest' -> 0 ->> 'name') = 'c/photo.jpg', 'biggest files come first');
select pg_temp.expect(jsonb_array_length(public.owner_storage_report() -> 'buckets') = 3, 'space is shown per kind of file');

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
select pg_temp.expect(public.is_admin() and not public.is_site_owner(), 'an admin is not the owner');
do $$ begin
  begin
    perform public.owner_storage_report();
    raise exception 'FAILED: an admin read the storage numbers';
  exception when insufficient_privilege then raise notice 'ok: an admin cannot read the storage numbers';
  end;
end $$;
select pg_temp.expect((select count(*) from public.site_owners) = 0, 'an admin cannot see who the owner is');
do $$ begin
  begin
    insert into public.site_owners (user_id) values ('00000000-0000-0000-0000-0000000000f2');
    raise exception 'FAILED: an admin made themselves owner';
  exception when insufficient_privilege then raise notice 'ok: an admin cannot make themselves owner';
  end;
end $$;
do $$ begin
  begin
    perform public._storage_report();
    raise exception 'FAILED: an admin called the inner report';
  exception when insufficient_privilege then raise notice 'ok: the inner report is closed to the website';
  end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f3';
do $$ begin
  begin
    perform public.owner_storage_report();
    raise exception 'FAILED: a member read the storage numbers';
  exception when insufficient_privilege then raise notice 'ok: a member cannot read the storage numbers';
  end;
end $$;
set local role anon;
do $$ begin
  begin
    perform public.owner_storage_report();
    raise exception 'FAILED: a visitor read the storage numbers';
  exception when insufficient_privilege then raise notice 'ok: a visitor cannot read the storage numbers';
  end;
end $$;
rollback;
