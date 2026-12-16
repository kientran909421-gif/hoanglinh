-- =====================================================================
-- Hoang Linh – Nền tảng AI hỗ trợ thiết kế & dự toán nhà ở
-- Migration 1: kiểu dữ liệu, bảng lõi, dữ liệu tham chiếu
-- =====================================================================

-- gen_random_uuid() có sẵn từ PostgreSQL 13, không cần pgcrypto

-- ---------- Kiểu liệt kê ----------
create type step_status as enum (
  'not_started', 'in_progress', 'waiting_info', 'waiting_approval',
  'completed', 'rejected', 'needs_revision'
);
create type fact_source as enum ('do_thuc_te', 'khach_cung_cap', 'tai_lieu', 'ai_de_xuat');
create type verify_status as enum ('chua_xac_minh', 'da_xac_minh', 'can_don_vi_chuyen_mon');
create type building_type as enum ('nha_pho', 'biet_thu', 'nha_vuon', 'khac');
create type approval_status as enum ('pending', 'approved', 'rejected');
create type doc_status as enum ('draft', 'for_review', 'approved', 'issued', 'superseded');
create type price_category as enum ('vat_lieu', 'nhan_cong', 'may_thi_cong', 'thiet_bi', 'van_chuyen', 'khac');
create type task_status as enum ('open', 'done', 'cancelled');
create type issue_status as enum ('open', 'answered', 'closed');

-- ---------- Tiện ích ----------
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- =====================================================================
-- 1. Tổ chức & quyền
-- =====================================================================
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table roles (
  code text primary key,
  name_vi text not null,
  sort int not null default 0
);

create table role_permissions (
  role_code text not null references roles(code) on delete cascade,
  permission text not null,
  primary key (role_code, permission)
);

-- profiles.id = auth.users.id (Supabase Auth)
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  org_id uuid not null references organizations(id),
  full_name text not null check (length(trim(full_name)) > 0),
  phone text,
  role_code text not null references roles(code),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on profiles (org_id);

-- =====================================================================
-- 2. Khách hàng & dự án
-- =====================================================================
create table customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  full_name text not null check (length(trim(full_name)) > 0),
  phone text,
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address text,
  lead_source text,
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on customers (org_id);

create table workflow_steps (
  step_no int primary key check (step_no between 1 and 16),
  code text not null unique,
  name_vi text not null,
  responsible_role text not null references roles(code),
  requires_approval boolean not null default false,
  depends_on int[] not null default '{}'
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  code text not null,
  customer_id uuid not null references customers(id),
  name text not null check (length(trim(name)) > 0),
  site_address text,
  building_type building_type not null default 'nha_pho',
  price_region text not null default 'Bắc Ninh',
  manager_id uuid references profiles(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code)
);
create index on projects (customer_id);

create table project_members (
  project_id uuid not null references projects(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  role_code text not null references roles(code),
  added_at timestamptz not null default now(),
  primary key (project_id, profile_id)
);
create index on project_members (profile_id);

create table project_steps (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  step_no int not null references workflow_steps(step_no),
  status step_status not null default 'not_started',
  assignee_id uuid references profiles(id),
  due_date date,
  note text,
  reject_reason text,
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (project_id, step_no)
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  step_no int references workflow_steps(step_no),
  title text not null check (length(trim(title)) > 0),
  description text,
  assignee_id uuid references profiles(id),
  due_date date,
  status task_status not null default 'open',
  raised_by_ai boolean not null default false,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on tasks (project_id);
create index on tasks (assignee_id) where status = 'open';

-- =====================================================================
-- 3. Yêu cầu & khảo sát
-- =====================================================================
create table checklist_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  kind text not null check (kind in ('requirement', 'survey')),
  name text not null,
  version int not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, kind, version)
);

create table checklist_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references checklist_templates(id) on delete cascade,
  group_code text not null,           -- A..E cho khảo sát; nhóm cho phỏng vấn
  group_name text not null,
  code text not null,                 -- vd 'A.mat_tien_rong'
  label text not null,
  help text,
  data_type text not null check (data_type in ('text','number','choice','multi','bool','date','photo')),
  unit text,
  options jsonb,                      -- danh sách lựa chọn cho choice/multi
  required boolean not null default false,
  requires_photo boolean not null default false,
  condition jsonb,                    -- điều kiện hiển thị: {"code":"...","equals":...}
  applies_to building_type[],         -- null = mọi loại nhà
  sort int not null default 0,
  unique (template_id, code)
);

create table requirements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  template_id uuid references checklist_templates(id),
  version int not null default 1,
  status doc_status not null default 'draft',
  report jsonb,                       -- Customer Requirement Report (bản đã chốt)
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, version)
);

create table surveys (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,              -- id tạo ở thiết bị, chống trùng khi đồng bộ offline
  project_id uuid not null references projects(id) on delete cascade,
  template_id uuid references checklist_templates(id),
  surveyor_id uuid references profiles(id),
  survey_date date not null default current_date,
  gps jsonb,
  status doc_status not null default 'draft',
  summary jsonb,                      -- nhận xét tổng hợp (ghi rõ phần AI đề xuất)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on surveys (project_id);

create table facts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  project_id uuid not null references projects(id) on delete cascade,
  requirement_id uuid references requirements(id) on delete cascade,
  survey_id uuid references surveys(id) on delete cascade,
  item_code text not null,
  value jsonb not null,
  unit text,
  source fact_source not null,
  verify verify_status not null default 'chua_xac_minh',
  evidence_doc_ids uuid[] not null default '{}',
  note text,
  supersedes uuid references facts(id),   -- không ghi đè: luôn thêm bản mới
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  -- Dữ liệu AI đề xuất không bao giờ được coi là đã xác minh
  constraint ai_never_verified check (source <> 'ai_de_xuat' or verify = 'chua_xac_minh')
);
create index on facts (project_id, item_code);
create index on facts (survey_id);
create index on facts (requirement_id);

-- Giá trị hiện hành của mỗi mục = bản ghi mới nhất chưa bị bản khác thay thế
create view current_facts with (security_invoker = true) as
select f.* from facts f
where not exists (select 1 from facts n where n.supersedes = f.id);

create table site_markers (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  survey_id uuid not null references surveys(id) on delete cascade,
  x numeric not null check (x between 0 and 1),   -- toạ độ tương đối trên sơ đồ
  y numeric not null check (y between 0 and 1),
  label text not null,
  note text,
  doc_ids uuid[] not null default '{}',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

create table open_issues (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  item_code text,
  question text not null,
  raised_by_ai boolean not null default false,
  raised_by uuid references profiles(id),
  answer text,
  answered_by uuid references profiles(id),
  status issue_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on open_issues (project_id) where status = 'open';

-- =====================================================================
-- 4. Tài liệu
-- =====================================================================
create table documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  kind text not null check (kind in ('photo','video','audio','legal','drawing','report','quote','other')),
  discipline text check (discipline in ('khao_sat','kien_truc','ket_cau','mep','du_toan','phap_ly')),
  title text not null,
  item_code text,                     -- gắn với hạng mục khảo sát
  survey_id uuid references surveys(id) on delete set null,
  current_version int not null default 1,
  status doc_status not null default 'draft',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on documents (project_id);

create table document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  version int not null,
  storage_path text not null,
  mime text,
  size_bytes bigint,
  checksum text,
  transcript text,                    -- văn bản chuyển từ ghi âm (nếu có)
  note text,
  uploaded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create table design_briefs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version int not null default 1,
  content jsonb not null,
  status doc_status not null default 'draft',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, version)
);

-- =====================================================================
-- 5. Dự toán
-- =====================================================================
create table price_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  category price_category not null,
  name text not null check (length(trim(name)) > 0),
  spec text,
  brand text,
  supplier text,
  unit text not null,
  unit_price numeric(18,2) not null check (unit_price >= 0),
  region text not null default 'Bắc Ninh',
  valid_from date not null,
  valid_to date,
  source text not null check (length(trim(source)) > 0),  -- bắt buộc có nguồn
  source_doc_id uuid references documents(id),
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from)
);
create index on price_items (org_id, category, region);

create table work_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  code text not null,
  name text not null,
  group_no int not null check (group_no between 1 and 16),
  unit text not null,
  formula text,                       -- vd 'dai * rong * cao'
  params jsonb,                       -- [{"key":"dai","label":"Chiều dài","unit":"m"}]
  note text,
  active boolean not null default true,
  unique (org_id, code)
);

create table boqs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version int not null default 1,
  status doc_status not null default 'draft',
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, version)
);

create table boq_lines (
  id uuid primary key default gen_random_uuid(),
  boq_id uuid not null references boqs(id) on delete cascade,
  work_item_id uuid references work_items(id),
  code text not null,
  name text not null,
  group_no int not null check (group_no between 1 and 16),
  unit text not null,
  formula text,
  params jsonb,
  quantity numeric(18,4) not null default 0 check (quantity >= 0),
  quantity_source text,               -- nguồn dữ liệu khối lượng
  drawing_ref text,                   -- bản vẽ tham chiếu
  price_item_id uuid references price_items(id),
  unit_price numeric(18,2) check (unit_price is null or unit_price >= 0),
  amount numeric(18,0) generated always as (round(quantity * coalesce(unit_price, 0), 0)) stored,
  note text,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
create index on boq_lines (boq_id);

create table quotes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  boq_id uuid not null references boqs(id),
  version int not null default 1,
  overhead_pct numeric(5,2) not null default 0 check (overhead_pct between 0 and 100),
  management_pct numeric(5,2) not null default 0 check (management_pct between 0 and 100),
  contingency_pct numeric(5,2) not null default 0 check (contingency_pct between 0 and 100),
  profit_pct numeric(5,2) not null default 0 check (profit_pct between 0 and 100),
  vat_pct numeric(5,2) not null default 0 check (vat_pct between 0 and 100),
  scope text,
  exclusions text,
  payment_terms jsonb,                -- [{"dot":1,"noi_dung":"...","ty_le":30}]
  valid_until date,
  status doc_status not null default 'draft',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, version)
);

create table quote_sections (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references quotes(id) on delete cascade,
  title text not null,
  body text,
  sort int not null default 0
);

-- =====================================================================
-- 6. Kiểm soát
-- =====================================================================
create table approvals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  step_no int references workflow_steps(step_no),
  object_type text not null,          -- 'step','quote','design_brief','document'
  object_id uuid,
  requested_by uuid not null references profiles(id),
  approver_id uuid references profiles(id),
  status approval_status not null default 'pending',
  request_note text,
  comment text,
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on approvals (project_id);
create index on approvals (status) where status = 'pending';

create table audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  actor uuid,
  at timestamptz not null default now()
);
create index on audit_log (table_name, record_id);

create table ai_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete set null,
  agent text not null,
  model text not null,
  input jsonb,
  output jsonb,
  tool_calls jsonb,
  input_tokens int,
  output_tokens int,
  cache_read_tokens int,
  cost_usd numeric(12,6),
  duration_ms int,
  error text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index on ai_runs (project_id);

-- ---------- updated_at triggers ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','customers','projects','project_steps','tasks','requirements',
    'surveys','open_issues','documents','design_briefs','price_items','boqs','boq_lines','quotes']
  loop
    execute format('create trigger trg_%1$s_updated before update on %1$I
                    for each row execute function set_updated_at()', t);
  end loop;
end $$;

-- =====================================================================
-- Dữ liệu tham chiếu
-- =====================================================================
insert into roles (code, name_vi, sort) values
  ('owner',      'Chủ doanh nghiệp', 1),
  ('pm',         'Quản lý dự án', 2),
  ('sales',      'Nhân viên kinh doanh', 3),
  ('surveyor',   'Kỹ sư khảo sát', 4),
  ('architect',  'Kiến trúc sư', 5),
  ('structural', 'Kỹ sư kết cấu', 6),
  ('mep',        'Kỹ sư MEP', 7),
  ('qs',         'Nhân viên dự toán QS', 8);

-- Quyền theo hành động. owner có mọi quyền (xử lý trong has_perm).
insert into role_permissions (role_code, permission) values
  ('pm','customer.view'),('pm','customer.edit'),('pm','project.create'),('pm','project.edit'),
  ('pm','project.all'),('pm','project.reopen'),('pm','requirement.edit'),('pm','survey.edit'),
  ('pm','document.edit'),('pm','brief.edit'),('pm','boq.edit'),('pm','quote.edit'),
  ('pm','approval.decide'),('pm','staff.view'),('pm','price.view'),('pm','audit.view'),
  ('pm','template.edit'),
  ('sales','customer.view'),('sales','customer.edit'),('sales','project.create'),
  ('sales','project.edit'),('sales','requirement.edit'),('sales','quote.view'),('sales','price.view'),
  ('surveyor','survey.edit'),('surveyor','document.edit'),
  ('architect','brief.edit'),('architect','document.edit'),
  ('structural','document.edit'),
  ('mep','document.edit'),
  ('qs','boq.edit'),('qs','quote.edit'),('qs','price.view'),('qs','price.edit'),
  ('qs','workitem.edit'),('qs','document.edit');

insert into workflow_steps (step_no, code, name_vi, responsible_role, requires_approval, depends_on) values
  (1,  'tao_du_an',        'Tạo dự án',                          'sales',      false, '{}'),
  (2,  'thong_tin_khach',  'Nhập thông tin khách hàng',          'sales',      false, '{1}'),
  (3,  'phong_van',        'Phỏng vấn nhu cầu khách hàng',       'sales',      false, '{2}'),
  (4,  'khao_sat',         'Khảo sát hiện trạng',                'surveyor',   false, '{2}'),
  (5,  'kiem_tra_khao_sat','Kiểm tra dữ liệu khảo sát',          'surveyor',   false, '{4}'),
  (6,  'bo_sung',          'Bổ sung dữ liệu còn thiếu',          'surveyor',   false, '{5}'),
  (7,  'nhiem_vu_tk',      'Lập nhiệm vụ thiết kế (Brief)',      'architect',  false, '{3,6}'),
  (8,  'kien_truc',        'Triển khai hồ sơ kiến trúc',         'architect',  false, '{7}'),
  (9,  'xac_nhan_kt',      'Xác nhận phương án kiến trúc',       'architect',  true,  '{8}'),
  (10, 'ket_cau_mep',      'Triển khai kết cấu và MEP',          'structural', false, '{9}'),
  (11, 'xung_dot',         'Kiểm tra xung đột',                  'pm',         false, '{10}'),
  (12, 'xac_nhan_hs',      'Xác nhận hồ sơ kỹ thuật',            'structural', true,  '{11}'),
  (13, 'boc_tach',         'Bóc tách khối lượng',                'qs',         false, '{12}'),
  (14, 'du_toan',          'Lập dự toán',                        'qs',         false, '{13}'),
  (15, 'duyet_bao_gia',    'Phê duyệt báo giá',                  'qs',         true,  '{14}'),
  (16, 'xuat_ho_so',       'Xuất hồ sơ PDF và Excel',            'qs',         false, '{15}');
