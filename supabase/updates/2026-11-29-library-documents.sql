-- Documents in the family Library (Sunil, 29 Nov 2026): a family member can
-- upload a PDF (a family story, a history, a letter), a Word file, or photos
-- of the pages (the site turns those into one PDF). It waits for the admin's
-- approval like a link, and is kept in private storage, so only signed-in
-- family members can open it.
-- Jaggi family tree database (jaggi-family-tree). Changes no existing rows.
-- Safe to run more than once. Undo: 2026-11-29-library-documents.rollback.sql
begin;

-- A safety copy of the Library as it is now, before the change.
create table if not exists public.library_links_backup_20261129 as table public.library_links;
revoke all on public.library_links_backup_20261129 from anon, authenticated;
alter table public.library_links_backup_20261129 enable row level security;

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
commit;

-- Check: should show 1 bucket and 3 policies.
select (select count(*) from storage.buckets where id = 'library-docs') as bucket,
       (select count(*) from pg_policies where tablename = 'objects' and policyname like '%library documents') as policies;
