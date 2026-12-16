-- =====================================================================
-- Migration 9: ảnh tham khảo khách thích (mục phỏng vấn nhu cầu kiểu ảnh)
-- Nhân viên kinh doanh lưu ảnh thành tài liệu nhóm 'nhu_cau'.
-- File nằm ở <project_id>/ghi-chu-nhu-cau/... (đã cho phép ở migration 8).
-- =====================================================================
alter table documents drop constraint if exists documents_discipline_check;
alter table documents add constraint documents_discipline_check
  check (discipline in ('khao_sat','kien_truc','ket_cau','mep','du_toan','phap_ly','nhu_cau'));

drop policy if exists doc_write on documents;
create policy doc_write on documents for insert to authenticated
  with check (can_access_project(project_id) and (
    has_perm('document.edit') or has_perm('survey.edit')
    or (has_perm('requirement.edit') and discipline = 'nhu_cau')));

drop policy if exists docv_insert on document_versions;
create policy docv_insert on document_versions for insert to authenticated
  with check (exists (select 1 from documents d where d.id = document_id and can_access_project(d.project_id)
                      and (has_perm('document.edit') or has_perm('survey.edit')
                           or (has_perm('requirement.edit') and d.discipline = 'nhu_cau'))));
