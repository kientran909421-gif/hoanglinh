-- =====================================================================
-- Migration 6: quy trình "báo giá trước, bản vẽ chi tiết sau" (18 bước)
-- Phác thảo phương án nhẹ → bóc khối lượng theo phác thảo → báo giá chi tiết
-- → khách chốt giá → mới triển khai hồ sơ kiến trúc/kết cấu/MEP
-- → đối chiếu báo giá theo bản vẽ thật và xuất hồ sơ.
-- Chạy được trên CSDL đã có dự án: trạng thái các bước cũ được chuyển theo mã bước.
-- =====================================================================

alter table workflow_steps drop constraint if exists workflow_steps_step_no_check;
alter table workflow_steps add constraint workflow_steps_step_no_check check (step_no between 1 and 18);

-- Bảng đổi số bước cũ → mới (theo mã bước)
create temp table step_map (old_no int primary key, new_no int not null);
insert into step_map values
  (1,1),(2,2),(3,3),(4,4),(5,5),(6,6),(7,7),
  (8,14),   -- kien_truc       → triển khai hồ sơ kiến trúc (sau khi khách chốt)
  (9,9),    -- xac_nhan_kt     → xác nhận phương án phác thảo
  (10,15),  -- ket_cau_mep
  (11,16),  -- xung_dot
  (12,17),  -- xac_nhan_hs
  (13,10),  -- boc_tach        → bóc khối lượng theo phác thảo
  (14,11),  -- du_toan         → lập báo giá chi tiết
  (15,12),  -- duyet_bao_gia
  (16,18);  -- xuat_ho_so      → đối chiếu báo giá cuối + xuất hồ sơ

-- Giữ trạng thái các bước của dự án hiện có rồi xoá để đánh số lại
create temp table old_steps as select * from project_steps;
delete from project_steps;

-- Định nghĩa lại 18 bước (đổi mã tạm để tránh trùng unique khi cập nhật)
update workflow_steps set code = code || '__old';
insert into workflow_steps (step_no, code, name_vi, responsible_role)
values (17, 'tmp17', 'tmp', 'owner'), (18, 'tmp18', 'tmp', 'owner');

update workflow_steps w set
  code = v.code, name_vi = v.name_vi, responsible_role = v.role,
  requires_approval = v.appr, depends_on = v.deps
from (values
  (1,  'tao_du_an',        'Tạo dự án',                                   'sales',      false, '{}'::int[]),
  (2,  'thong_tin_khach',  'Nhập thông tin khách hàng',                   'sales',      false, '{1}'),
  (3,  'phong_van',        'Phỏng vấn nhu cầu khách hàng',                'sales',      false, '{2}'),
  (4,  'khao_sat',         'Khảo sát hiện trạng',                         'surveyor',   false, '{2}'),
  (5,  'kiem_tra_khao_sat','Kiểm tra dữ liệu khảo sát',                   'surveyor',   false, '{4}'),
  (6,  'bo_sung',          'Bổ sung dữ liệu còn thiếu',                   'surveyor',   false, '{5}'),
  (7,  'nhiem_vu_tk',      'Lập nhiệm vụ thiết kế (Brief)',               'architect',  false, '{3,6}'),
  (8,  'phac_thao',        'Phác thảo phương án (bản nhẹ)',               'architect',  false, '{7}'),
  (9,  'xac_nhan_phuong_an','Xác nhận phương án phác thảo',               'architect',  true,  '{8}'),
  (10, 'boc_tach',         'Bóc khối lượng theo phác thảo',               'qs',         false, '{9}'),
  (11, 'du_toan',          'Lập báo giá chi tiết',                        'qs',         false, '{10}'),
  (12, 'duyet_bao_gia',    'Phê duyệt báo giá',                           'qs',         true,  '{11}'),
  (13, 'khach_chot_gia',   'Khách chốt giá',                              'sales',      false, '{12}'),
  (14, 'kien_truc',        'Triển khai hồ sơ kiến trúc',                  'architect',  false, '{13}'),
  (15, 'ket_cau_mep',      'Triển khai kết cấu và MEP',                   'structural', false, '{14}'),
  (16, 'xung_dot',         'Kiểm tra xung đột',                           'pm',         false, '{15}'),
  (17, 'xac_nhan_hs',      'Xác nhận hồ sơ kỹ thuật',                     'structural', true,  '{16}'),
  (18, 'doi_chieu_xuat',   'Đối chiếu báo giá theo bản vẽ, xuất hồ sơ',   'qs',         true,  '{17}')
) as v(step_no, code, name_vi, role, appr, deps)
where w.step_no = v.step_no;

-- Dựng lại bước cho mọi dự án: giữ trạng thái theo bảng đổi số, bước mới = chưa bắt đầu
insert into project_steps (id, project_id, step_no, status, assignee_id, due_date, note,
                           reject_reason, started_at, completed_at, updated_at)
select coalesce(o.id, gen_random_uuid()), p.id, ws.step_no,
       coalesce(o.status, 'not_started'::step_status), o.assignee_id, o.due_date, o.note,
       o.reject_reason, o.started_at, o.completed_at, coalesce(o.updated_at, now())
from projects p
cross join workflow_steps ws
left join step_map m on m.new_no = ws.step_no
left join old_steps o on o.project_id = p.id and o.step_no = m.old_no;

update approvals a set step_no = m.new_no from step_map m where a.step_no = m.old_no;
update tasks t set step_no = m.new_no from step_map m where t.step_no = m.old_no;

-- Giai đoạn dự án cho dashboard
create or replace view project_progress with (security_invoker = true) as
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
    when cur.step_no <= 9 then 'phuong_an'
    when cur.step_no <= 13 then 'bao_gia'
    when cur.step_no <= 17 then 'thiet_ke'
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

drop table step_map;
drop table old_steps;
