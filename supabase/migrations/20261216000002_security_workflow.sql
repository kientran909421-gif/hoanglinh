-- =====================================================================
-- Migration 2: hàm phân quyền, RLS, workflow engine, audit log
-- Nguyên tắc: client chỉ đọc/ghi qua RLS; chuyển trạng thái bước và
-- phê duyệt chỉ qua hàm RPC để luật nghiệp vụ không bị bỏ qua.
-- =====================================================================

-- ---------- Hàm ngữ cảnh người dùng ----------
create or replace function app_org() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from profiles where id = auth.uid() and active
$$;

create or replace function app_role() returns text
language sql stable security definer set search_path = public as $$
  select role_code from profiles where id = auth.uid() and active
$$;

create or replace function has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select pr.role_code = 'owner'
            or exists (select 1 from role_permissions rp
                       where rp.role_code = pr.role_code and rp.permission = p)
       from profiles pr where pr.id = auth.uid() and pr.active),
    false)
$$;

create or replace function can_access_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p
    where p.id = pid and p.org_id = app_org()
      and (has_perm('project.all')
           or exists (select 1 from project_members m
                      where m.project_id = p.id and m.profile_id = auth.uid()))
  )
$$;

-- ---------- Audit log ----------
create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (table_name, record_id, action, old_data, new_data, actor)
  values (tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', null),
          tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          auth.uid());
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','customers','projects','project_members','project_steps','tasks',
    'checklist_templates','checklist_items','requirements','surveys','facts','site_markers','open_issues',
    'documents','document_versions','design_briefs','price_items','work_items','boqs','boq_lines',
    'quotes','quote_sections','approvals','role_permissions']
  loop
    execute format('create trigger trg_%1$s_audit after insert or update or delete on %1$I
                    for each row execute function audit_row()', t);
  end loop;
end $$;

-- ---------- Tạo dự án: sinh 16 bước, thêm người tạo làm thành viên ----------
create or replace function on_project_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into project_steps (project_id, step_no, status, started_at, completed_at)
  select new.id, ws.step_no,
         case when ws.step_no = 1 then 'completed'::step_status
              when ws.step_no = 2 then 'in_progress'::step_status
              else 'not_started'::step_status end,
         case when ws.step_no in (1,2) then now() end,
         case when ws.step_no = 1 then now() end
  from workflow_steps ws;

  if auth.uid() is not null then
    insert into project_members (project_id, profile_id, role_code)
    select new.id, auth.uid(), app_role()
    on conflict do nothing;
  end if;
  return new;
end $$;

create trigger trg_project_created after insert on projects
for each row execute function on_project_created();

-- ---------- Workflow engine ----------
-- Chuyển trạng thái được phép (ngoài luồng phê duyệt)
create or replace function step_transition_allowed(cur step_status, nxt step_status) returns boolean
language sql immutable as $$
  select (cur, nxt) in (
    ('not_started'::step_status,   'in_progress'::step_status),
    ('in_progress',                'waiting_info'),
    ('waiting_info',               'in_progress'),
    ('in_progress',                'completed'),
    ('rejected',                   'needs_revision'),
    ('needs_revision',             'in_progress'),
    ('completed',                  'needs_revision')
  )
$$;

create or replace function set_step_status(p_project uuid, p_step int, p_status step_status, p_note text default null)
returns project_steps
language plpgsql security definer set search_path = public as $$
declare
  s project_steps;
  ws workflow_steps;
  unmet int;
begin
  if not can_access_project(p_project) then
    raise exception 'Không có quyền truy cập dự án' using errcode = '42501';
  end if;

  select * into s from project_steps where project_id = p_project and step_no = p_step for update;
  if not found then raise exception 'Không tìm thấy bước %', p_step using errcode = 'P0002'; end if;
  select * into ws from workflow_steps where step_no = p_step;

  if not (app_role() in (ws.responsible_role, 'owner', 'pm') or s.assignee_id = auth.uid()) then
    raise exception 'Vai trò của bạn không phụ trách bước này' using errcode = '42501';
  end if;

  if p_status in ('waiting_approval', 'rejected') then
    raise exception 'Dùng luồng phê duyệt để chuyển sang %', p_status using errcode = '22023';
  end if;

  if not step_transition_allowed(s.status, p_status) then
    raise exception 'Không thể chuyển từ % sang %', s.status, p_status using errcode = '22023';
  end if;

  if p_status = 'completed' and ws.requires_approval then
    raise exception 'Bước % cần được phê duyệt trước khi hoàn thành', p_step using errcode = '22023';
  end if;

  if s.status = 'completed' and p_status = 'needs_revision' and not has_perm('project.reopen') then
    raise exception 'Chỉ quản lý mới được mở lại bước đã hoàn thành' using errcode = '42501';
  end if;

  if s.status = 'not_started' and p_status = 'in_progress' then
    select count(*) into unmet
    from unnest(ws.depends_on) d
    join project_steps ps on ps.project_id = p_project and ps.step_no = d
    where ps.status <> 'completed';
    if unmet > 0 then
      raise exception 'Các bước trước (%) chưa hoàn thành', array_to_string(ws.depends_on, ', ')
        using errcode = '22023';
    end if;
  end if;

  update project_steps set
    status = p_status,
    note = coalesce(p_note, note),
    started_at = case when p_status = 'in_progress' and started_at is null then now() else started_at end,
    completed_at = case when p_status = 'completed' then now() when p_status = 'needs_revision' then null else completed_at end
  where id = s.id
  returning * into s;
  return s;
end $$;

create or replace function request_approval(
  p_project uuid, p_step int, p_object_type text default 'step', p_object_id uuid default null,
  p_approver uuid default null, p_note text default null)
returns approvals
language plpgsql security definer set search_path = public as $$
declare
  s project_steps;
  ws workflow_steps;
  a approvals;
begin
  if not can_access_project(p_project) then
    raise exception 'Không có quyền truy cập dự án' using errcode = '42501';
  end if;
  select * into s from project_steps where project_id = p_project and step_no = p_step for update;
  select * into ws from workflow_steps where step_no = p_step;
  if not found or not ws.requires_approval then
    raise exception 'Bước % không có cổng phê duyệt', p_step using errcode = '22023';
  end if;
  if s.status <> 'in_progress' then
    raise exception 'Chỉ gửi duyệt khi bước đang thực hiện (hiện: %)', s.status using errcode = '22023';
  end if;
  if not (app_role() in (ws.responsible_role, 'owner', 'pm') or s.assignee_id = auth.uid()) then
    raise exception 'Vai trò của bạn không phụ trách bước này' using errcode = '42501';
  end if;

  update project_steps set status = 'waiting_approval', reject_reason = null where id = s.id;
  insert into approvals (project_id, step_no, object_type, object_id, requested_by, approver_id, request_note)
  values (p_project, p_step, p_object_type, p_object_id, auth.uid(), p_approver, p_note)
  returning * into a;
  return a;
end $$;

create or replace function decide_approval(p_approval uuid, p_approve boolean, p_comment text default null)
returns approvals
language plpgsql security definer set search_path = public as $$
declare a approvals;
begin
  select * into a from approvals where id = p_approval for update;
  if not found then raise exception 'Không tìm thấy yêu cầu duyệt' using errcode = 'P0002'; end if;
  if not can_access_project(a.project_id) or not has_perm('approval.decide') then
    raise exception 'Bạn không có quyền phê duyệt' using errcode = '42501';
  end if;
  if a.status <> 'pending' then
    raise exception 'Yêu cầu này đã được xử lý' using errcode = '22023';
  end if;
  if a.requested_by = auth.uid() and app_role() <> 'owner' then
    raise exception 'Không tự duyệt yêu cầu của chính mình' using errcode = '42501';
  end if;
  if not p_approve and coalesce(trim(p_comment), '') = '' then
    raise exception 'Cần ghi lý do khi từ chối' using errcode = '22023';
  end if;

  update approvals set
    status = case when p_approve then 'approved'::approval_status else 'rejected'::approval_status end,
    comment = p_comment, decided_by = auth.uid(), decided_at = now()
  where id = a.id returning * into a;

  if a.step_no is not null then
    update project_steps set
      status = case when p_approve then 'completed'::step_status else 'rejected'::step_status end,
      completed_at = case when p_approve then now() end,
      reject_reason = case when p_approve then null else p_comment end
    where project_id = a.project_id and step_no = a.step_no;
  end if;

  if a.object_type = 'quote' and a.object_id is not null then
    update quotes set status = case when p_approve then 'approved'::doc_status else 'draft'::doc_status end
    where id = a.object_id;
  elsif a.object_type = 'design_brief' and a.object_id is not null then
    update design_briefs set status = case when p_approve then 'approved'::doc_status else 'draft'::doc_status end
    where id = a.object_id;
  end if;
  return a;
end $$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['organizations','roles','role_permissions','profiles','customers','workflow_steps',
    'projects','project_members','project_steps','tasks','checklist_templates','checklist_items',
    'requirements','surveys','facts','site_markers','open_issues','documents','document_versions',
    'design_briefs','price_items','work_items','boqs','boq_lines','quotes','quote_sections',
    'approvals','audit_log','ai_runs']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Dữ liệu tham chiếu: ai đăng nhập cũng đọc được
create policy ref_read on roles for select to authenticated using (true);
create policy ref_read on role_permissions for select to authenticated using (true);
create policy ref_read on workflow_steps for select to authenticated using (true);
create policy owner_write on role_permissions for all to authenticated
  using (app_role() = 'owner') with check (app_role() = 'owner');

create policy org_read on organizations for select to authenticated using (id = app_org());

create policy profile_read on profiles for select to authenticated using (org_id = app_org());
create policy profile_self_update on profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid() and role_code = app_role() and org_id = app_org());
create policy profile_admin on profiles for all to authenticated
  using (org_id = app_org() and app_role() = 'owner')
  with check (org_id = app_org() and app_role() = 'owner');

-- Khách hàng
create policy customer_read on customers for select to authenticated
  using (org_id = app_org() and has_perm('customer.view'));
create policy customer_insert on customers for insert to authenticated
  with check (org_id = app_org() and has_perm('customer.edit'));
create policy customer_update on customers for update to authenticated
  using (org_id = app_org() and has_perm('customer.edit'))
  with check (org_id = app_org());

-- Dự án
create policy project_read on projects for select to authenticated
  using (org_id = app_org() and (has_perm('project.all') or created_by = auth.uid() or can_access_project(id)));
create policy project_insert on projects for insert to authenticated
  with check (org_id = app_org() and has_perm('project.create') and created_by = auth.uid());
create policy project_update on projects for update to authenticated
  using (can_access_project(id) and has_perm('project.edit')) with check (org_id = app_org());

create policy member_read on project_members for select to authenticated using (can_access_project(project_id));
create policy member_write on project_members for all to authenticated
  using (can_access_project(project_id) and has_perm('project.edit'))
  with check (can_access_project(project_id) and has_perm('project.edit'));

-- Bước workflow: chỉ đọc + đổi người phụ trách/hạn; trạng thái đổi qua RPC
create policy step_read on project_steps for select to authenticated using (can_access_project(project_id));
create policy step_assign on project_steps for update to authenticated
  using (can_access_project(project_id) and has_perm('project.edit'))
  with check (can_access_project(project_id));
-- Chặn đổi trạng thái trực tiếp kể cả khi có quyền update
create or replace function guard_step_status() returns trigger
language plpgsql as $$
begin
  -- Hàm RPC chạy với quyền chủ sở hữu (security definer) nên current_user khác 'authenticated'
  if new.status is distinct from old.status and current_user = 'authenticated' then
    raise exception 'Đổi trạng thái bước qua set_step_status / phê duyệt' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_guard_step_status before update on project_steps
for each row execute function guard_step_status();

create policy task_rw on tasks for all to authenticated
  using (can_access_project(project_id)) with check (can_access_project(project_id));

-- Checklist mẫu
create policy tpl_read on checklist_templates for select to authenticated using (org_id = app_org());
create policy tpl_write on checklist_templates for all to authenticated
  using (org_id = app_org() and has_perm('template.edit'))
  with check (org_id = app_org() and has_perm('template.edit'));
create policy tpl_item_read on checklist_items for select to authenticated
  using (exists (select 1 from checklist_templates t where t.id = template_id and t.org_id = app_org()));
create policy tpl_item_write on checklist_items for all to authenticated
  using (has_perm('template.edit') and exists (select 1 from checklist_templates t where t.id = template_id and t.org_id = app_org()))
  with check (has_perm('template.edit') and exists (select 1 from checklist_templates t where t.id = template_id and t.org_id = app_org()));

-- Yêu cầu, khảo sát, dữ liệu
create policy req_read on requirements for select to authenticated using (can_access_project(project_id));
create policy req_write on requirements for insert to authenticated
  with check (can_access_project(project_id) and has_perm('requirement.edit'));
create policy req_update on requirements for update to authenticated
  using (can_access_project(project_id) and has_perm('requirement.edit'))
  with check (can_access_project(project_id));

create policy survey_read on surveys for select to authenticated using (can_access_project(project_id));
create policy survey_insert on surveys for insert to authenticated
  with check (can_access_project(project_id) and has_perm('survey.edit'));
create policy survey_update on surveys for update to authenticated
  using (can_access_project(project_id) and has_perm('survey.edit'))
  with check (can_access_project(project_id));

-- facts: chỉ thêm, không sửa/xoá (thay đổi = thêm bản mới có supersedes)
create policy fact_read on facts for select to authenticated using (can_access_project(project_id));
create policy fact_insert on facts for insert to authenticated
  with check (
    can_access_project(project_id) and created_by = auth.uid()
    and (
      (survey_id is not null and has_perm('survey.edit')) or
      (requirement_id is not null and has_perm('requirement.edit'))
    )
  );
-- Chỉ xác minh (đổi verify) được phép update, giá trị không đổi
create policy fact_verify on facts for update to authenticated
  using (can_access_project(project_id) and (has_perm('survey.edit') or has_perm('requirement.edit')))
  with check (can_access_project(project_id));
create or replace function guard_fact_update() returns trigger
language plpgsql as $$
begin
  if (new.value, new.item_code, new.source, new.project_id, new.created_by, new.supersedes)
     is distinct from (old.value, old.item_code, old.source, old.project_id, old.created_by, old.supersedes) then
    raise exception 'Không sửa dữ liệu đã ghi; hãy thêm bản mới (supersedes)' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_guard_fact_update before update on facts
for each row execute function guard_fact_update();

create policy marker_rw on site_markers for all to authenticated
  using (exists (select 1 from surveys s where s.id = survey_id and can_access_project(s.project_id)))
  with check (has_perm('survey.edit') and exists (select 1 from surveys s where s.id = survey_id and can_access_project(s.project_id)));

create policy issue_rw on open_issues for all to authenticated
  using (can_access_project(project_id)) with check (can_access_project(project_id));

-- Tài liệu
create policy doc_read on documents for select to authenticated using (can_access_project(project_id));
create policy doc_write on documents for insert to authenticated
  with check (can_access_project(project_id) and has_perm('document.edit') or
              can_access_project(project_id) and has_perm('survey.edit'));
create policy doc_update on documents for update to authenticated
  using (can_access_project(project_id) and (has_perm('document.edit') or has_perm('survey.edit')))
  with check (can_access_project(project_id));
create policy docv_read on document_versions for select to authenticated
  using (exists (select 1 from documents d where d.id = document_id and can_access_project(d.project_id)));
create policy docv_insert on document_versions for insert to authenticated
  with check (exists (select 1 from documents d where d.id = document_id and can_access_project(d.project_id))
              and (has_perm('document.edit') or has_perm('survey.edit')));

create policy brief_read on design_briefs for select to authenticated using (can_access_project(project_id));
create policy brief_write on design_briefs for insert to authenticated
  with check (can_access_project(project_id) and has_perm('brief.edit'));
create policy brief_update on design_briefs for update to authenticated
  using (can_access_project(project_id) and has_perm('brief.edit') and status in ('draft','for_review'))
  with check (can_access_project(project_id));

-- Đơn giá & danh mục công việc
create policy price_read on price_items for select to authenticated
  using (org_id = app_org() and (has_perm('price.view') or has_perm('price.edit')));
create policy price_write on price_items for all to authenticated
  using (org_id = app_org() and has_perm('price.edit'))
  with check (org_id = app_org() and has_perm('price.edit'));
create policy wi_read on work_items for select to authenticated using (org_id = app_org());
create policy wi_write on work_items for all to authenticated
  using (org_id = app_org() and has_perm('workitem.edit'))
  with check (org_id = app_org() and has_perm('workitem.edit'));

-- Bóc tách & báo giá
create policy boq_read on boqs for select to authenticated using (can_access_project(project_id));
create policy boq_write on boqs for all to authenticated
  using (can_access_project(project_id) and has_perm('boq.edit'))
  with check (can_access_project(project_id) and has_perm('boq.edit'));
create policy boql_read on boq_lines for select to authenticated
  using (exists (select 1 from boqs b where b.id = boq_id and can_access_project(b.project_id)));
create policy boql_write on boq_lines for all to authenticated
  using (has_perm('boq.edit') and exists (select 1 from boqs b where b.id = boq_id and b.status = 'draft' and can_access_project(b.project_id)))
  with check (has_perm('boq.edit') and exists (select 1 from boqs b where b.id = boq_id and b.status = 'draft' and can_access_project(b.project_id)));

create policy quote_read on quotes for select to authenticated
  using (can_access_project(project_id) and (has_perm('quote.view') or has_perm('quote.edit')));
create policy quote_insert on quotes for insert to authenticated
  with check (can_access_project(project_id) and has_perm('quote.edit'));
create policy quote_update on quotes for update to authenticated
  using (can_access_project(project_id) and has_perm('quote.edit') and status in ('draft','for_review'))
  with check (can_access_project(project_id) and status in ('draft','for_review'));
create policy qs_read on quote_sections for select to authenticated
  using (exists (select 1 from quotes q where q.id = quote_id and can_access_project(q.project_id)));
create policy qs_write on quote_sections for all to authenticated
  using (has_perm('quote.edit') and exists (select 1 from quotes q where q.id = quote_id and q.status = 'draft' and can_access_project(q.project_id)))
  with check (has_perm('quote.edit') and exists (select 1 from quotes q where q.id = quote_id and q.status = 'draft' and can_access_project(q.project_id)));

-- Phê duyệt: đọc; tạo/quyết định qua RPC
create policy approval_read on approvals for select to authenticated using (can_access_project(project_id));

-- Audit & AI log
create policy audit_read on audit_log for select to authenticated using (has_perm('audit.view'));
create policy ai_read on ai_runs for select to authenticated
  using (created_by = auth.uid() or has_perm('audit.view'));
create policy ai_insert on ai_runs for insert to authenticated
  with check (created_by = auth.uid() and (project_id is null or can_access_project(project_id)));

-- Quyền thực thi RPC
revoke all on function set_step_status(uuid,int,step_status,text) from public;
revoke all on function request_approval(uuid,int,text,uuid,uuid,text) from public;
revoke all on function decide_approval(uuid,boolean,text) from public;
grant execute on function set_step_status(uuid,int,step_status,text) to authenticated;
grant execute on function request_approval(uuid,int,text,uuid,uuid,text) to authenticated;
grant execute on function decide_approval(uuid,boolean,text) to authenticated;
