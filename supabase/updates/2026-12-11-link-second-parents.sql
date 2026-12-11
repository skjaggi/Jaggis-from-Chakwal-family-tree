-- Link children to their parent's husband or wife (Sunil, 11 Dec 2026:
-- "both existing parents should be marked as parents even for adoptive kids").
-- Finds every child linked to only ONE parent while that parent has exactly
-- one recorded husband or wife, and links the child to that husband or wife
-- too, with the same kind (an adopted child stays adopted) and certainty.
-- On 11 Dec 2026 this was 20 children of 10 couples (Raman Deep, Surinder,
-- Navneet, Gagan Deep, Sanjeev, Rohit, Shubha, Robin, Anju Talwar, Ajay Talwar).
-- If the number is not 20, nothing is changed and the script stops.
-- Undo: 2026-12-11-link-second-parents.rollback.sql
--
-- STEP 1 (look only, changes nothing): run this first and check the list.
--   select c.given_name || ' ' || coalesce(c.surname, '') as child,
--          p.given_name || ' ' || coalesce(p.surname, '') as linked_parent,
--          s.given_name || ' ' || coalesce(s.surname, '') as will_also_link
--   from public.parent_child l
--   join public.people c on c.id = l.child_id
--   join public.people p on p.id = l.parent_id
--   join public.unions u on l.parent_id in (u.partner_a, u.partner_b)
--   join public.people s on s.id = case when u.partner_a = l.parent_id then u.partner_b else u.partner_a end
--   where (select count(*) from public.parent_child x where x.child_id = l.child_id) = 1
--     and (select count(*) from public.unions y where l.parent_id in (y.partner_a, y.partner_b)) = 1
--   order by 2, 1;

begin;

create temporary table second_parent_links on commit drop as
select l.child_id,
       case when u.partner_a = l.parent_id then u.partner_b else u.partner_a end as parent_id,
       l.kind, l.confidence
from public.parent_child l
join public.unions u on l.parent_id in (u.partner_a, u.partner_b)
where (select count(*) from public.parent_child x where x.child_id = l.child_id) = 1
  and (select count(*) from public.unions y where l.parent_id in (y.partner_a, y.partner_b)) = 1;

do $$
declare n int := (select count(*) from second_parent_links);
begin
  if n <> 20 then
    raise exception 'Expected 20 children to link, found %. Nothing was changed. Send this number to Claude.', n;
  end if;
end $$;

insert into public.parent_child (parent_id, child_id, kind, confidence, note)
select parent_id, child_id, kind, confidence, 'Second parent linked 2026-12-11'
from second_parent_links
on conflict (parent_id, child_id) do nothing;

commit;

-- STEP 3 (check): should say 20.
select count(*) as linked_today from public.parent_child where note = 'Second parent linked 2026-12-11';
