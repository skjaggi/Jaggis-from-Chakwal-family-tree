-- Undo 2026-12-06-senior-admins.sql: no Senior Admins; every admin can again
-- make admins and use the Book maker and Ask AI. Nothing else is touched.
begin;
drop trigger if exists guard_admin_roles on public.profiles;
drop trigger if exists guard_admin_roles on public.invites;
drop function if exists public._guard_admin_roles();

drop policy if exists "senior admin manages book drafts" on public.book_drafts;
drop policy if exists "admin manages book drafts" on public.book_drafts;
create policy "admin manages book drafts" on public.book_drafts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "senior admin manages book photos" on storage.objects;
drop policy if exists "admin manages book photos" on storage.objects;
create policy "admin manages book photos" on storage.objects for all to authenticated
  using (bucket_id = 'book-photos' and public.is_admin())
  with check (bucket_id = 'book-photos' and public.is_admin());
drop policy if exists "senior admin manages book shares" on public.book_shares;
drop policy if exists "admin manages book shares" on public.book_shares;
create policy "admin manages book shares" on public.book_shares for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "senior admin manages shared book photos" on storage.objects;
drop policy if exists "admin manages shared book photos" on storage.objects;
create policy "admin manages shared book photos" on storage.objects for all to authenticated
  using (bucket_id = 'book-shared' and public.is_admin())
  with check (bucket_id = 'book-shared' and public.is_admin());

drop policy if exists "senior admin reads ai settings" on public.ai_settings;
drop policy if exists "admin reads ai settings" on public.ai_settings;
create policy "admin reads ai settings" on public.ai_settings for select to authenticated
  using (public.is_admin());
drop policy if exists "senior admin changes ai settings" on public.ai_settings;
drop policy if exists "admin changes ai settings" on public.ai_settings;
create policy "admin changes ai settings" on public.ai_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "senior admin reads ai usage" on public.ai_usage;
drop policy if exists "admin reads ai usage" on public.ai_usage;
create policy "admin reads ai usage" on public.ai_usage for select to authenticated
  using (public.is_admin());
drop policy if exists "senior admin reads ai findings" on public.ai_findings;
drop policy if exists "admin reads ai findings" on public.ai_findings;
create policy "admin reads ai findings" on public.ai_findings for select to authenticated
  using (public.is_admin());
drop policy if exists "senior admin reviews ai findings" on public.ai_findings;
drop policy if exists "admin reviews ai findings" on public.ai_findings;
create policy "admin reviews ai findings" on public.ai_findings for update to authenticated
  using (public.is_admin()) with check (public.is_admin() and status in ('pending', 'used', 'declined'));
drop policy if exists "senior admin removes ai findings" on public.ai_findings;
drop policy if exists "admin removes ai findings" on public.ai_findings;
create policy "admin removes ai findings" on public.ai_findings for delete to authenticated
  using (public.is_admin());

drop function if exists public.set_senior_admin(uuid, boolean);
drop function if exists public.senior_admin_ids();
drop function if exists public._is_senior(uuid);
drop function if exists public.is_senior_admin();
drop table if exists public.senior_admins;
commit;
