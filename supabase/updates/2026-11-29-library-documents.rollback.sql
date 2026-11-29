-- Undo 2026-11-29-library-documents.sql. Removes every document from the Library.
-- First, in Supabase: Storage > library-docs > select all files > Delete, then
-- delete the bucket. (Files can't be deleted from the SQL Editor.)
-- Jaggi family tree database (jaggi-family-tree).
begin;
delete from public.library_links where kind = 'document';
drop policy if exists "add library documents" on storage.objects;
drop policy if exists "family reads library documents" on storage.objects;
drop policy if exists "remove library documents" on storage.objects;
alter table public.library_links drop constraint if exists library_links_kind_ok;
alter table public.library_links add constraint library_links_kind_ok check (
  (kind = 'link' and url is not null and photo_path is null)
  or (kind = 'photo' and url is null and visibility = 'family'
      and photo_path = id::text || '/photo.jpg'
      and jsonb_typeof(faces) = 'array' and jsonb_array_length(faces) <= 100));
alter table public.library_links drop column if exists file_path;
alter table public.library_links drop column if exists cover_path;
alter table public.library_links drop column if exists file_name;
alter table public.library_links drop column if exists file_type;
alter table public.library_links drop column if exists file_size;
alter table public.library_links drop column if exists page_count;
commit;
-- The safety copy public.library_links_backup_20261129 is kept. Once you are
-- happy, remove it with:  drop table public.library_links_backup_20261129;
