-- =====================================================================
-- Migration 3: Supabase Storage – bucket riêng tư cho file dự án
-- Quy ước đường dẫn: <project_id>/<loại>/<tên file>
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', false, 524288000)   -- tối đa 500 MB/file (video)
on conflict (id) do nothing;

create policy "project files read" on storage.objects for select to authenticated
  using (bucket_id = 'project-files'
         and public.can_access_project(((storage.foldername(name))[1])::uuid));

create policy "project files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files'
              and public.can_access_project(((storage.foldername(name))[1])::uuid)
              and (public.has_perm('document.edit') or public.has_perm('survey.edit')
                   or public.has_perm('quote.edit') or public.has_perm('price.edit')));
-- Không cho xoá/sửa file qua client: phiên bản mới = file mới.
