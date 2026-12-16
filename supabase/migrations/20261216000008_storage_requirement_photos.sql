-- =====================================================================
-- Migration 8: nhân viên kinh doanh được tải ảnh ghi chú buổi gặp khách
-- (đường dẫn <project_id>/ghi-chu-nhu-cau/<file>) để AI tổng hợp nhu cầu.
-- =====================================================================
drop policy if exists "project files upload" on storage.objects;
create policy "project files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files'
              and public.can_access_project(((storage.foldername(name))[1])::uuid)
              and (public.has_perm('document.edit') or public.has_perm('survey.edit')
                   or public.has_perm('quote.edit') or public.has_perm('price.edit')
                   or (public.has_perm('requirement.edit') and (storage.foldername(name))[2] = 'ghi-chu-nhu-cau')));
