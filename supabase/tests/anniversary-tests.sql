-- Anniversaries (day and month of a marriage) and set_marriage_year(): who sees,
-- adds, changes and removes them. Runs after birthday-tests.sql.
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if not ok then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.pid(n text) returns uuid language sql as $$ select id from public.people where given_name = n limit 1 $$;
create or replace function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true) $$;
\set ADMIN '00000000-0000-0000-0000-00000000000a'
\set SUNIL '00000000-0000-0000-0000-00000000000b'
\set OM '00000000-0000-0000-0000-00000000000c'
update public.profiles set claimed_person_id = pg_temp.pid('Sunil Kumar') where id = :'SUNIL';
update public.profiles set claimed_person_id = null where id = :'OM';
-- A marriage in Sunil's branch, and one with neither partner in it.
select u.id as mine, u.start_date as mine_year from public.unions u
 where u.partner_a in (select public._branch_of(pg_temp.pid('Sunil Kumar')))
    or u.partner_b in (select public._branch_of(pg_temp.pid('Sunil Kumar'))) limit 1 \gset
select u.id as other from public.unions u
 where u.partner_a not in (select public._branch_of(pg_temp.pid('Sunil Kumar')))
   and u.partner_b not in (select public._branch_of(pg_temp.pid('Sunil Kumar')))
   and u.partner_a not in (select public._ancestors_of(pg_temp.pid('Sunil Kumar')))
   and u.partner_b not in (select public._ancestors_of(pg_temp.pid('Sunil Kumar'))) limit 1 \gset

select set_config('my.mine', :'mine', false), set_config('my.other', :'other', false);
begin;
set local role authenticated;
select pg_temp.as_user(:'OM');
insert into public.anniversaries (union_id, month, day) values (:'mine', 6, 14);
select pg_temp.expect((select added_by from public.anniversaries where union_id = :'mine') = :'OM', 'any member adds an anniversary and is recorded as who added it');
do $$ begin
  insert into public.anniversaries (union_id, month, day) values ((select id from public.unions limit 1 offset 1), 4, 31);
  raise exception 'FAILED: 31 April was accepted';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a day that does not exist is refused';
end $$;
select pg_temp.as_user(:'SUNIL');
update public.anniversaries set day = 15 where union_id = :'mine';
select pg_temp.expect((select day from public.anniversaries where union_id = :'mine') = 15, 'a branch admin of the couple can change it');
select pg_temp.as_user(:'ADMIN');
insert into public.anniversaries (union_id, month, day) values (:'other', 9, 1);
select pg_temp.as_user(:'OM');
with x as (update public.anniversaries set day = 2 where union_id = :'other' returning 1) select pg_temp.expect((select count(*) from x) = 0, 'a member cannot change an anniversary someone else added');
with x as (delete from public.anniversaries where union_id = :'other' returning 1) select pg_temp.expect((select count(*) from x) = 0, 'a member cannot remove an anniversary someone else added');
select pg_temp.expect((select count(*) from public.anniversaries) = 2, 'members see the family''s anniversaries');
-- Marriage year.
do $$ begin
  perform public.set_marriage_year(current_setting('my.mine')::uuid, '1960');
  raise exception 'FAILED: a member with no branch changed a marriage year';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a member who does not look after the couple cannot change the marriage year';
end $$;
select pg_temp.as_user(:'SUNIL');
select public.set_marriage_year(:'mine', '1961');
reset role;
select pg_temp.expect((select start_date from public.unions where id = :'mine') = '1961', 'a branch admin of the couple can set the marriage year');
set local role authenticated;
do $$ begin
  perform public.set_marriage_year(current_setting('my.other')::uuid, '1960');
  raise exception 'FAILED: a branch admin changed a marriage outside their branch';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a branch admin cannot change a marriage outside their branch';
end $$;
do $$ begin
  perform public.set_marriage_year(current_setting('my.mine')::uuid, '19x1');
  raise exception 'FAILED: a year that is not four digits was accepted';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a marriage year must be four digits';
end $$;
select pg_temp.as_user(:'ADMIN');
select public.set_marriage_year(:'other', '');
reset role;
select pg_temp.expect((select start_date from public.unions where id = :'other') is null, 'the admin can clear a marriage year');
rollback;

-- Visitors see no anniversaries.
begin;
set local role anon;
select pg_temp.as_user('');
select pg_temp.expect((select count(*) from public.anniversaries) = 0, 'visitors see no anniversaries');
rollback;

-- Day and month of death: same rules as birthdays.
select id as dead from public.people where id not in (select public._branch_of(pg_temp.pid('Sunil Kumar'))) limit 1 \gset
begin;
set local role authenticated;
select pg_temp.as_user(:'OM');
insert into public.death_days (person_id, month, day) values (:'dead', 3, 14);
select pg_temp.expect((select added_by from public.death_days where person_id = :'dead') = :'OM', 'any member adds a day of death');
select pg_temp.as_user(:'SUNIL');
with x as (update public.death_days set day = 2 where person_id = :'dead' returning 1) select pg_temp.expect((select count(*) from x) = 0, 'a branch admin cannot change a day of death outside their branch someone else added');
select pg_temp.as_user(:'ADMIN');
with x as (update public.death_days set day = 2 where person_id = :'dead' returning 1) select pg_temp.expect((select count(*) from x) = 1, 'the admin can change it');
reset role;
set local role anon;
select pg_temp.as_user('');
select pg_temp.expect((select count(*) from public.death_days) = 0, 'visitors see no days of death');
rollback;
