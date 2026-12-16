-- Xoá dự án: chỉ chủ doanh nghiệp, phải gõ đúng mã dự án để xác nhận.
-- Không xoá dự án khách đã chốt giá (bước 13 hoàn thành) để giữ hồ sơ hợp đồng.
-- Mọi dòng bị xoá (kể cả dữ liệu con xoá dây chuyền) vẫn được audit_log ghi lại để khôi phục khi cần.
create or replace function delete_project(p_project uuid, p_confirm_code text) returns void
language plpgsql security definer set search_path = public as $$
declare p projects;
begin
  select * into p from projects where id = p_project and org_id = app_org();
  if not found then raise exception 'Không tìm thấy dự án' using errcode = 'P0002'; end if;
  if app_role() <> 'owner' then
    raise exception 'Chỉ chủ doanh nghiệp được xoá dự án' using errcode = '42501';
  end if;
  if coalesce(trim(p_confirm_code), '') <> p.code then
    raise exception 'Mã xác nhận không khớp, gõ đúng mã dự án %', p.code using errcode = '22023';
  end if;
  if exists (select 1 from project_steps where project_id = p_project and step_no = 13 and status = 'completed') then
    raise exception 'Khách đã chốt giá nên không xoá được dự án này' using errcode = '22023';
  end if;
  delete from projects where id = p_project;
end $$;
revoke all on function delete_project(uuid, text) from public;
grant execute on function delete_project(uuid, text) to authenticated;
