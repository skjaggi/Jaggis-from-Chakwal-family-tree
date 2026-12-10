-- Birthdays (day and month only): who sees them, who can add, change and remove them.
-- Runs after policy-tests.sql.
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
-- Someone outside Sunil's line (not below him, not above him).
select id as other from public.people
 where id not in (select public._branch_of(pg_temp.pid('Sunil Kumar')))
   and id not in (select public._ancestors_of(pg_temp.pid('Sunil Kumar'))) limit 1 \gset

begin;
set local role authenticated;
select pg_temp.as_user(:'OM');
insert into public.birthdays (person_id, month, day) values (pg_temp.pid('Sunil Kumar'), 3, 14);
select pg_temp.expect((select added_by from public.birthdays where person_id = pg_temp.pid('Sunil Kumar')) = :'OM', 'any member adds a birthday and is recorded as who added it');
do $$ begin
  insert into public.birthdays (person_id, month, day) values ((select id from public.people where given_name <> 'Sunil Kumar' limit 1), 2, 30);
  raise exception 'FAILED: 30 February was accepted';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a day that does not exist is refused';
end $$;
select pg_temp.as_user(:'SUNIL');
update public.birthdays set day = 15 where person_id = pg_temp.pid('Sunil Kumar');
select pg_temp.expect((select day from public.birthdays where person_id = pg_temp.pid('Sunil Kumar')) = 15, 'the person''s branch admin can change it');
select pg_temp.expect((select added_by from public.birthdays where person_id = pg_temp.pid('Sunil Kumar')) = :'OM', 'who added it does not change');
select pg_temp.as_user(:'ADMIN');
insert into public.birthdays (person_id, month, day) values (:'other', 6, 1);
select pg_temp.as_user(:'OM');
with x as (update public.birthdays set day = 2 where month = 6 returning 1) select pg_temp.expect((select count(*) from x) = 0, 'a member cannot change a birthday someone else added');
with x as (delete from public.birthdays where month = 6 returning 1) select pg_temp.expect((select count(*) from x) = 0, 'a member cannot remove a birthday someone else added');
select pg_temp.expect((select count(*) from public.birthdays) = 2, 'members see the family''s birthdays');
select pg_temp.as_user(:'ADMIN');
with x as (delete from public.birthdays where month = 6 returning 1) select pg_temp.expect((select count(*) from x) = 1, 'the admin can remove any birthday');
reset role;
set local role anon;
select pg_temp.as_user('');
select pg_temp.expect((select count(*) from public.birthdays) = 0, 'visitors see no birthdays');
reset role;
-- Reminder emails: each member sees and changes only their own choice.
set local role authenticated;
select pg_temp.as_user(:'OM');
insert into public.reminder_emails (frequency) values ('weekly');
select pg_temp.as_user(:'SUNIL');
insert into public.reminder_emails (frequency) values ('monthly');
select pg_temp.expect((select count(*) from public.reminder_emails) = 1, 'a member sees only their own reminder choice');
update public.reminder_emails set frequency = 'weekly';
select pg_temp.as_user(:'OM');
select pg_temp.expect((select frequency from public.reminder_emails) = 'weekly', 'changing your own choice does not touch anyone else''s');
do $$ begin
  insert into public.reminder_emails (frequency) values ('daily');
  raise exception 'FAILED: an unknown frequency was accepted';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: only weekly or monthly';
end $$;
do $$ begin
  perform public.visible_people_for(gen_random_uuid());
  raise exception 'FAILED: a member could call visible_people_for';
exception when others then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: members cannot ask whose details someone else sees';
end $$;
reset role;
select pg_temp.expect((select count(*) from public.visible_people_for(:'SUNIL')) > 0
  and (select count(*) from public.visible_people_for(:'SUNIL')) < (select count(*) from public.people), 'visible_people_for gives a member''s own branch, not everyone');
rollback;
