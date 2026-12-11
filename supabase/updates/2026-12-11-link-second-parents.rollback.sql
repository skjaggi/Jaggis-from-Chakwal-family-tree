-- Undo 2026-12-11-link-second-parents.sql: removes only the links it added.
delete from public.parent_child where note = 'Second parent linked 2026-12-11';
