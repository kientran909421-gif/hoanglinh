-- Lịch sử hội thoại với các agent AI (lưu nguyên nội dung trả về để gửi lại đúng thứ tự, chỉ thêm, không sửa).
create table agent_messages (
  id bigint generated always as identity primary key,
  project_id uuid not null references projects(id) on delete cascade,
  agent text not null check (agent in ('customer','survey','brief','qs')),
  role text not null check (role in ('user','assistant')),
  content jsonb not null,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index on agent_messages (project_id, agent, id);
alter table agent_messages enable row level security;
create policy agent_msg_read on agent_messages for select to authenticated
  using (can_access_project(project_id));
create policy agent_msg_insert on agent_messages for insert to authenticated
  with check (can_access_project(project_id) and created_by = auth.uid());
