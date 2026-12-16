-- =====================================================================
-- Migration 4: view tổng hợp cho dashboard (tuân theo RLS của người xem)
-- =====================================================================
create view project_progress with (security_invoker = true) as
select
  p.id as project_id,
  p.code,
  p.name,
  p.org_id,
  p.building_type,
  p.created_at,
  cur.step_no as current_step,
  ws.name_vi as current_step_name,
  cur.status as current_status,
  case
    when cur.step_no is null then 'hoan_thanh'
    when cur.step_no <= 3 then 'tiep_nhan'
    when cur.step_no <= 6 then 'khao_sat'
    when cur.step_no <= 12 then 'thiet_ke'
    when cur.step_no <= 15 then 'du_toan'
    else 'xuat_ho_so'
  end as phase,
  exists (select 1 from project_steps w where w.project_id = p.id and w.status = 'waiting_approval') as waiting_approval,
  (select count(*) from project_steps o
    where o.project_id = p.id and o.status <> 'completed' and o.due_date < current_date)
  + (select count(*) from tasks t
    where t.project_id = p.id and t.status = 'open' and t.due_date < current_date) as overdue_count
from projects p
left join lateral (
  select s.step_no, s.status from project_steps s
  where s.project_id = p.id and s.status <> 'completed'
  order by s.step_no limit 1
) cur on true
left join workflow_steps ws on ws.step_no = cur.step_no;

-- Tạo doanh nghiệp + tài khoản chủ DN đầu tiên (chạy một lần bằng quyền quản trị).
-- Người dùng phải được tạo trước trong Supabase Auth.
create or replace function bootstrap_owner(p_email text, p_org_name text, p_full_name text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid; oid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'Chưa có tài khoản đăng nhập cho %', p_email; end if;
  if exists (select 1 from profiles where id = uid) then raise exception 'Tài khoản đã có hồ sơ'; end if;
  insert into organizations (name) values (p_org_name) returning id into oid;
  insert into profiles (id, org_id, full_name, role_code) values (uid, oid, p_full_name, 'owner');
  return oid;
end $$;
revoke all on function bootstrap_owner(text,text,text) from public, anon, authenticated;
