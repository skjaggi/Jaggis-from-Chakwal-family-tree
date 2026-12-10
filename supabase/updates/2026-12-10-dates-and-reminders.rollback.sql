-- Undo 2026-12-10-dates-and-reminders.sql: no exact dates and no reminder
-- emails. Removes the four small tables (and any birthdays, anniversaries,
-- days of death and email choices typed in them), their functions, the key
-- and the daily run. The tree itself is not touched.
select cron.unschedule(jobid) from cron.job where jobname = 'coming-up-emails';
delete from public.app_secrets where name = 'reminders_key';
begin;
drop table if exists public.reminder_emails;
drop table if exists public.anniversaries;
drop table if exists public.death_days;
drop table if exists public.birthdays;
drop function if exists public.visible_people_for(uuid);
drop function if exists public.set_marriage_year(uuid, text);
drop function if exists public.can_edit_anniversary(uuid, uuid);
drop function if exists public.can_manage_union(uuid);
drop function if exists public.can_edit_birthday(uuid, uuid);
drop function if exists public._birthdays_stamp();
drop function if exists public.is_member();
commit;
