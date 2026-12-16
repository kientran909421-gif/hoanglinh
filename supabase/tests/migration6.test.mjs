// Kiểm thử migration 6 (quy trình 18 bước) trên CSDL ĐÃ có dự án theo quy trình 16 bước cũ.
// Chạy: node supabase/tests/migration6.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const migDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const files = readdirSync(migDir).filter((f) => f.endsWith('.sql') && !f.includes('storage')).sort();
const db = new PGlite();
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role authenticated nologin;
  create role anon nologin;
`);
const before = files.filter((f) => f < '20261216000006');
for (const f of before) await db.exec(readFileSync(join(migDir, f), 'utf8'));

const ORG = '00000000-0000-0000-0000-0000000000a1';
const OWNER = '10000000-0000-0000-0000-000000000001';
await db.exec(`
  insert into organizations (id, name) values ('${ORG}', 'Cty A');
  insert into auth.users (id) values ('${OWNER}');
  insert into profiles (id, org_id, full_name, role_code) values ('${OWNER}', '${ORG}', 'Chủ DN', 'owner');
  insert into customers (id, org_id, full_name, created_by) values ('20000000-0000-0000-0000-000000000001', '${ORG}', 'Khách', '${OWNER}');
  insert into projects (id, org_id, code, customer_id, name, created_by)
    values ('30000000-0000-0000-0000-000000000001', '${ORG}', 'BN-1', '20000000-0000-0000-0000-000000000001', 'Nhà', '${OWNER}');
`);
const P = '30000000-0000-0000-0000-000000000001';
// Giả lập dự án cũ: bước 1–9 xong (9 đã duyệt), có yêu cầu duyệt ở bước 9
await db.exec(`set session_replication_role = replica;
  update project_steps set status = 'completed', completed_at = now() where project_id = '${P}' and step_no <= 9;
  set session_replication_role = origin;
  insert into approvals (project_id, step_no, object_type, requested_by, status)
    values ('${P}', 9, 'step', '${OWNER}', 'approved');`);
assert.equal((await db.query(`select count(*)::int n from project_steps`)).rows[0].n, 16);

await db.exec(readFileSync(join(migDir, files.find((f) => f.startsWith('20261216000006'))), 'utf8'));

const steps = (await db.query(`select ps.step_no, ws.code, ps.status from project_steps ps
  join workflow_steps ws using (step_no) where project_id = $1 order by step_no`, [P])).rows;
assert.equal(steps.length, 18);
const st = Object.fromEntries(steps.map((s) => [s.code, s.status]));
for (const c of ['tao_du_an', 'thong_tin_khach', 'phong_van', 'khao_sat', 'kiem_tra_khao_sat', 'bo_sung', 'nhiem_vu_tk', 'xac_nhan_phuong_an'])
  assert.equal(st[c], 'completed', c);
assert.equal(st.kien_truc, 'completed');          // hồ sơ kiến trúc cũ đã làm vẫn giữ
assert.equal(st.phac_thao, 'not_started');        // bước mới
assert.equal(st.khach_chot_gia, 'not_started');
assert.equal(st.boc_tach, 'not_started');
assert.equal(steps.find((s) => s.code === 'kien_truc').step_no, 14);
const [a] = (await db.query(`select step_no from approvals`)).rows;
assert.equal(a.step_no, 9);
const gates = (await db.query(`select step_no from workflow_steps where requires_approval order by 1`)).rows.map((r) => r.step_no);
assert.deepEqual(gates, [9, 12, 17, 18]);
// Dự án mới sau migration sinh đủ 18 bước
await db.exec(`insert into projects (org_id, code, customer_id, name, created_by)
  values ('${ORG}', 'BN-2', '20000000-0000-0000-0000-000000000001', 'Nhà 2', '${OWNER}')`);
assert.equal((await db.query(`select count(*)::int n from project_steps ps join projects p on p.id = ps.project_id where p.code = 'BN-2'`)).rows[0].n, 18);
console.log('✓ Migration 6 chuyển đúng dự án cũ sang quy trình 18 bước');
