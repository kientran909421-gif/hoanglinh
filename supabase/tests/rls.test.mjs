// Kiểm thử schema, RLS và workflow engine trên PGlite (Postgres chạy trong Node).
// Mô phỏng tối thiểu Supabase: schema auth, hàm auth.uid(), role authenticated.
// Chạy: node supabase/tests/rls.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const migDir = join(here, '..', 'migrations');

const db = new PGlite();
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role authenticated nologin;
  create role anon nologin;
  grant usage on schema public, auth to authenticated;
`);
for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql') && !f.includes('storage')).sort()) {
  await db.exec(readFileSync(join(migDir, f), 'utf8'));
}
await db.exec(`
  grant select, insert, update, delete on all tables in schema public to authenticated;
  grant execute on all functions in schema public to authenticated;
`);

// ---------- Dữ liệu ----------
const ORG = '00000000-0000-0000-0000-0000000000a1';
const ORG2 = '00000000-0000-0000-0000-0000000000a2';
const U = {
  owner: '10000000-0000-0000-0000-000000000001',
  sales: '10000000-0000-0000-0000-000000000002',
  surveyor: '10000000-0000-0000-0000-000000000003',
  qs: '10000000-0000-0000-0000-000000000004',
  outsider: '10000000-0000-0000-0000-000000000009',
};
await db.exec(`
  insert into organizations (id, name) values ('${ORG}', 'Cty A'), ('${ORG2}', 'Cty B');
  insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(',')};
  insert into profiles (id, org_id, full_name, role_code) values
    ('${U.owner}', '${ORG}', 'Chủ DN', 'owner'),
    ('${U.sales}', '${ORG}', 'Kinh doanh', 'sales'),
    ('${U.surveyor}', '${ORG}', 'Khảo sát', 'surveyor'),
    ('${U.qs}', '${ORG}', 'QS', 'qs'),
    ('${U.outsider}', '${ORG2}', 'Người ngoài', 'owner');
`);

async function as(user, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
  try { return await fn(); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}
const q = (sql, p) => db.query(sql, p).then((r) => r.rows);
async function fails(promise, pattern) {
  try { await promise; } catch (e) { if (pattern) assert.match(e.message, pattern); return; }
  assert.fail('Mong đợi lỗi nhưng câu lệnh chạy thành công');
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { console.error('  ✗', name, '\n   ', e.message); process.exitCode = 1; }
}

// ---------- Kiểm thử ----------
let customerId, projectId;

await test('Kinh doanh tạo được khách hàng và dự án; dự án sinh 18 bước', () => as(U.sales, async () => {
  [{ id: customerId }] = await q(`insert into customers (org_id, full_name, phone, created_by)
    values ($1, 'Nguyễn Văn A', '0900000000', $2) returning id`, [ORG, U.sales]);
  [{ id: projectId }] = await q(`insert into projects (org_id, code, customer_id, name, created_by)
    values ($1, 'BN-001', $2, 'Nhà phố anh A', $3) returning id`, [ORG, customerId, U.sales]);
  const steps = await q(`select step_no, status from project_steps where project_id = $1 order by step_no`, [projectId]);
  assert.equal(steps.length, 18);
  assert.equal(steps[0].status, 'completed');
  assert.equal(steps[1].status, 'in_progress');
}));

await test('Kỹ sư khảo sát không thấy dự án khi chưa là thành viên', () => as(U.surveyor, async () => {
  assert.equal((await q(`select id from projects`)).length, 0);
}));

await test('Công ty khác không thấy dự án và khách hàng', () => as(U.outsider, async () => {
  assert.equal((await q(`select id from projects`)).length, 0);
  assert.equal((await q(`select id from customers`)).length, 0);
}));

await test('Kỹ sư khảo sát không xem được thông tin khách hàng', async () => {
  await as(U.owner, () => q(`insert into project_members (project_id, profile_id, role_code) values ($1,$2,'surveyor')`, [projectId, U.surveyor]));
  await as(U.surveyor, async () => {
    assert.equal((await q(`select id from projects`)).length, 1);
    assert.equal((await q(`select id from customers`)).length, 0);
  });
});

await test('Không đổi trạng thái bước trực tiếp bằng UPDATE', () => as(U.owner, async () => {
  await fails(q(`update project_steps set status = 'completed' where project_id = $1 and step_no = 3`, [projectId]), /set_step_status/);
}));

await test('Không bắt đầu bước khi bước phụ thuộc chưa xong', () => as(U.surveyor, async () => {
  await fails(q(`select set_step_status($1, 4, 'in_progress')`, [projectId]), /chưa hoàn thành/);
}));

await test('Hoàn thành bước 2 rồi khảo sát bắt đầu bước 4', async () => {
  await as(U.sales, () => q(`select set_step_status($1, 2, 'completed')`, [projectId]));
  await as(U.surveyor, async () => {
    const [{ set_step_status: s }] = await q(`select set_step_status($1, 4, 'in_progress')`, [projectId]);
    assert.ok(s);
  });
});

await test('Vai trò không phụ trách không đổi được bước', () => as(U.qs, async () => {
  await fails(q(`select set_step_status($1, 3, 'in_progress')`, [projectId]), /quyền|phụ trách/);
}));

await test('Bước cần duyệt không thể tự đánh dấu Completed', async () => {
  // Cho dự án chạy tới bước 9 bằng quyền owner (bỏ qua nội dung, chỉ test luật)
  await as(U.owner, async () => {
    await q(`select set_step_status($1, 3, 'in_progress')`, [projectId]);
    await q(`select set_step_status($1, 3, 'completed')`, [projectId]);
    await q(`select set_step_status($1, 4, 'completed')`, [projectId]);
    for (const n of [5, 6, 7, 8]) {
      await q(`select set_step_status($1, ${n}, 'in_progress')`, [projectId]);
      await q(`select set_step_status($1, ${n}, 'completed')`, [projectId]);
    }
    await q(`select set_step_status($1, 9, 'in_progress')`, [projectId]);
    await fails(q(`select set_step_status($1, 9, 'completed')`, [projectId]), /phê duyệt/);
  });
});

let approvalId;
await test('Gửi duyệt → từ chối cần lý do → Rejected → Needs Revision', async () => {
  await as(U.owner, async () => {
    [{ id: approvalId }] = await q(`select (request_approval($1, 9)).id`, [projectId]);
    await fails(q(`select decide_approval($1, false, '')`, [approvalId]), /lý do/);
    await q(`select decide_approval($1, false, 'Thiếu mặt cắt')`, [approvalId]);
    const [s] = await q(`select status, reject_reason from project_steps where project_id=$1 and step_no=9`, [projectId]);
    assert.equal(s.status, 'rejected');
    assert.equal(s.reject_reason, 'Thiếu mặt cắt');
    await q(`select set_step_status($1, 9, 'needs_revision')`, [projectId]);
    await q(`select set_step_status($1, 9, 'in_progress')`, [projectId]);
    [{ id: approvalId }] = await q(`select (request_approval($1, 9)).id`, [projectId]);
    await q(`select decide_approval($1, true, 'Đạt')`, [approvalId]);
    const [s2] = await q(`select status from project_steps where project_id=$1 and step_no=9`, [projectId]);
    assert.equal(s2.status, 'completed');
  });
});

await test('Người không có quyền duyệt không duyệt được', async () => {
  await as(U.owner, async () => {
    await q(`select set_step_status($1, 10, 'in_progress')`, [projectId]);
    await q(`select set_step_status($1, 10, 'completed')`, [projectId]);
    await q(`select set_step_status($1, 11, 'in_progress')`, [projectId]);
    await q(`select set_step_status($1, 11, 'completed')`, [projectId]);
    await q(`select set_step_status($1, 12, 'in_progress')`, [projectId]);
    [{ id: approvalId }] = await q(`select (request_approval($1, 12)).id`, [projectId]);
    await q(`insert into project_members (project_id, profile_id, role_code) values ($1,$2,'qs')`, [projectId, U.qs]);
  });
  await as(U.qs, () => fails(q(`select decide_approval($1, true, 'ok')`, [approvalId]), /quyền/));
});

let surveyId;
await test('Dữ liệu khảo sát: AI không được đánh dấu đã xác minh', () => as(U.surveyor, async () => {
  [{ id: surveyId }] = await q(`insert into surveys (project_id, surveyor_id) values ($1,$2) returning id`, [projectId, U.surveyor]);
  await q(`insert into facts (project_id, survey_id, item_code, value, unit, source, verify, created_by)
           values ($1,$2,'A.mat_tien_rong','5.2','m','do_thuc_te','da_xac_minh',$3)`, [projectId, surveyId, U.surveyor]);
  await fails(q(`insert into facts (project_id, survey_id, item_code, value, source, verify, created_by)
           values ($1,$2,'A.dien_tich','100','ai_de_xuat','da_xac_minh',$3)`, [projectId, surveyId, U.surveyor]), /ai_never_verified/);
}));

await test('Không sửa giá trị dữ liệu đã ghi; sửa = thêm bản mới', () => as(U.surveyor, async () => {
  const [f] = await q(`select id from facts where item_code='A.mat_tien_rong'`);
  await fails(q(`update facts set value='6' where id=$1`, [f.id]), /bản mới/);
  await q(`insert into facts (project_id, survey_id, item_code, value, unit, source, created_by, supersedes)
           values ($1,$2,'A.mat_tien_rong','5.25','m','do_thuc_te',$3,$4)`, [projectId, surveyId, U.surveyor, f.id]);
  const cur = await q(`select value from current_facts where item_code='A.mat_tien_rong'`);
  assert.equal(cur.length, 1);
  assert.equal(cur[0].value, 5.25);
}));

await test('Không ghi dữ liệu thay người khác (created_by)', () => as(U.surveyor, async () => {
  await fails(q(`insert into facts (project_id, survey_id, item_code, value, source, created_by)
           values ($1,$2,'A.x','1','do_thuc_te',$3)`, [projectId, surveyId, U.owner]), /row-level security/);
}));

await test('Đơn giá bắt buộc có nguồn; chỉ QS/chủ DN sửa được', async () => {
  await as(U.qs, async () => {
    await fails(q(`insert into price_items (org_id, category, name, unit, unit_price, valid_from, source)
                   values ($1,'vat_lieu','Xi măng PCB40','bao',95000,'2026-12-01','  ')`, [ORG]), /check/);
    await q(`insert into price_items (org_id, category, name, unit, unit_price, valid_from, source)
             values ($1,'vat_lieu','Xi măng PCB40','bao',95000,'2026-12-01','Báo giá NCC X ngày 01/12/2026')`, [ORG]);
  });
  await as(U.sales, () => fails(q(`insert into price_items (org_id, category, name, unit, unit_price, valid_from, source)
             values ($1,'vat_lieu','Cát','m3',300000,'2026-12-01','tự nhập')`, [ORG]), /row-level security/));
});

await test('Thành tiền dòng khối lượng = khối lượng × đơn giá', () => as(U.qs, async () => {
  const [{ id: boq }] = await q(`insert into boqs (project_id) values ($1) returning id`, [projectId]);
  const [l] = await q(`insert into boq_lines (boq_id, code, name, group_no, unit, quantity, unit_price)
                       values ($1,'XAY.01','Xây tường 220',4,'m3',12.5,1250000) returning amount`, [boq]);
  assert.equal(Number(l.amount), 15625000);
}));

await test('Không xoá được đơn giá đã dùng trong phần tách VL/NC; đơn giá chưa dùng thì xoá được', () => as(U.qs, async () => {
  const [{ id: used }] = await q(`insert into price_items (org_id, category, name, unit, unit_price, valid_from, source)
    values ($1,'nhan_cong','Nhân công nề','công',400000,'2026-12-01','Báo giá tổ đội ngày 01/12/2026') returning id`, [ORG]);
  const [{ id: free }] = await q(`insert into price_items (org_id, category, name, unit, unit_price, valid_from, source)
    values ($1,'vat_lieu','Gạch','viên',1500,'2026-12-01','Báo giá NCC Y ngày 01/12/2026') returning id`, [ORG]);
  const [{ id: boq }] = await q(`insert into boqs (project_id, version) values ($1, 2) returning id`, [projectId]);
  await q(`insert into boq_lines (boq_id, code, name, group_no, unit, quantity, unit_price, cost_parts, norm_source)
    values ($1,'XAY.02','Xây tường',4,'m3',1,600000,$2::jsonb,'Định mức nội bộ')`,
    [boq, JSON.stringify([{ kind: 'nc', price_item_id: used, coef: 1.5, price: 400000, name: 'Nhân công nề', unit: 'công' }])]);
  await fails(q(`delete from price_items where id=$1`, [used]), /không xoá được/);
  await q(`delete from price_items where id=$1`, [free]);
  assert.equal((await q(`select 1 from price_items where id=$1`, [free])).length, 0);
}));

await test('Audit log ghi lại thay đổi kèm người thực hiện', () => as(U.owner, async () => {
  const rows = await q(`select actor from audit_log where table_name='facts'`);
  assert.ok(rows.length >= 2);
  assert.ok(rows.every((r) => r.actor === U.surveyor));
}));


await test('Kinh doanh lưu được ảnh tham khảo nhu cầu, không lưu được bản vẽ kiến trúc', () => as(U.sales, async () => {
  const [{ id: d }] = await q(`insert into documents (project_id, kind, discipline, title, item_code, created_by)
    values ($1,'photo','nhu_cau','Ảnh tham khảo','KT.tham_khao',$2) returning id`, [projectId, U.sales]);
  await q(`insert into document_versions (document_id, version, storage_path, uploaded_by) values ($1,1,'x/ghi-chu-nhu-cau/a.jpg',$2)`, [d, U.sales]);
  await fails(q(`insert into documents (project_id, kind, discipline, title, created_by)
    values ($1,'drawing','kien_truc','Mặt bằng',$2)`, [projectId, U.sales]), /row-level security/);
}));

await test('Dashboard view chỉ hiện dự án người xem được phép', async () => {
  await as(U.owner, async () => {
    const rows = await q(`select current_step, phase from project_progress`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].current_step, 12);
    assert.equal(rows[0].phase, 'bao_gia');
  });
  await as(U.outsider, async () => assert.equal((await q(`select * from project_progress`)).length, 0));
});
await test('Chỉ chủ DN xoá được dự án, phải gõ đúng mã; dữ liệu con xoá theo và vẫn có audit', async () => {
  const [{ id: pid, code }] = await as(U.owner, () => q(`insert into projects (org_id, code, customer_id, name, created_by)
    select org_id, 'BN-TEST-DEL', customer_id, 'Dự án xoá thử', $1 from projects where id=$2 returning id, code`, [U.owner, projectId]));
  await as(U.qs, () => fails(q(`select delete_project($1,$2)`, [pid, code]), /chủ doanh nghiệp/));
  await as(U.owner, async () => {
    await fails(q(`select delete_project($1,'sai')`, [pid]), /không khớp/);
    await q(`select delete_project($1,$2)`, [pid, code]);
    assert.equal((await q(`select 1 from projects where id=$1`, [pid])).length, 0);
    assert.equal((await q(`select 1 from project_steps where project_id=$1`, [pid])).length, 0);
    assert.ok((await q(`select 1 from audit_log where table_name='projects' and record_id=$1 and new_data is null`, [pid])).length === 1);
  });
});

console.log(`\n${passed} kiểm thử đạt${process.exitCode ? ', CÓ LỖI' : ''}`);
