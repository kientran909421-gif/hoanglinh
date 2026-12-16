import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STEP_STATUS, BUILDING_TYPES } from "@/lib/labels";
import { StepControls, ApprovalDecision } from "./step-controls";
import { ProjectAdmin } from "./project-admin";

export const metadata = { title: "Chi tiết dự án" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ProjectPage(props: PageProps<"/du-an/[id]">) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const supabase = await createClient();

  const [proj, steps, approvals] = await Promise.all([
    supabase.from("projects")
      .select("id, code, name, site_address, building_type, price_region, customer_id, created_at, customers(full_name, phone)")
      .eq("id", id).maybeSingle(),
    supabase.from("project_steps")
      .select("step_no, status, note, reject_reason, due_date, started_at, completed_at, workflow_steps(name_vi, responsible_role, requires_approval, roles(name_vi))")
      .eq("project_id", id).order("step_no"),
    supabase.from("approvals")
      .select("id, step_no, status, request_note, comment, created_at, decided_at, requested:profiles!approvals_requested_by_fkey(full_name), decider:profiles!approvals_decided_by_fkey(full_name)")
      .eq("project_id", id).order("created_at", { ascending: false }),
  ]);
  for (const r of [proj, steps, approvals]) if (r.error) throw new Error("Không tải được dự án: " + r.error.message);
  if (!proj.data) notFound();

  const p = proj.data;
  const customer = p.customers as unknown as { full_name: string; phone: string | null } | null;
  const canDecide = can(user, "approval.decide");
  const pending = (approvals.data ?? []).filter((a) => a.status === "pending");
  const canEdit = can(user, "project.edit");
  const canDelete = user.role === "owner";
  const customers = canEdit
    ? (await supabase.from("customers").select("id, full_name, phone").is("deleted_at", null).order("full_name")).data ?? []
    : [];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/du-an" className="text-sm text-stone-500">← Dự án</Link>
        <h1 className="text-2xl font-semibold"><span className="font-mono text-base text-stone-500">{p.code}</span> {p.name}</h1>
        <p className="text-sm text-stone-600">
          {BUILDING_TYPES[p.building_type]} · {p.site_address ?? "chưa có địa chỉ"} · Khách: {customer?.full_name ?? "—"}
          {customer?.phone && <> · <a href={`tel:${customer.phone}`} className="underline">{customer.phone}</a></>}
        </p>
        <ProjectAdmin initialMode={sp["thao-tac"] === "sua" ? "edit" : sp["thao-tac"] === "xoa" ? "delete" : ""} project={p} customers={customers} canEdit={canEdit} canDelete={canDelete} />
        <nav className="mt-3 flex flex-wrap gap-2 text-sm">
          <Link href={`/du-an/${p.id}/nhu-cau`} className="btn-secondary">Phỏng vấn nhu cầu</Link>
          <Link href={`/du-an/${p.id}/khao-sat`} className="btn-secondary">Khảo sát hiện trạng</Link>
          <Link href={`/du-an/${p.id}/nhiem-vu`} className="btn-secondary">Nhiệm vụ thiết kế</Link>
          <Link href={`/du-an/${p.id}/du-toan`} className="btn-secondary">Dự toán và báo giá</Link>
        </nav>
      </div>

      {pending.length > 0 && (
        <section className="card border-violet-200 bg-violet-50/40">
          <h2 className="font-semibold">Chờ phê duyệt</h2>
          {pending.map((a) => {
            const req = a.requested as unknown as { full_name: string } | null;
            return (
              <div key={a.id} className="mt-3 border-t border-violet-100 pt-3 text-sm">
                <div>Bước {a.step_no} · gửi bởi {req?.full_name ?? "—"} lúc {new Date(a.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</div>
                {a.request_note && <div className="text-stone-600">{a.request_note}</div>}
                {canDecide ? <ApprovalDecision projectId={p.id} approvalId={a.id} /> : <div className="text-xs text-stone-500">Đang chờ người có quyền duyệt.</div>}
              </div>
            );
          })}
        </section>
      )}

      <section className="card p-0">
        <h2 className="px-4 pt-4 font-semibold">Quy trình 18 bước</h2>
        <ol className="mt-2 divide-y divide-stone-100">
          {(steps.data ?? []).map((s) => {
            const ws = s.workflow_steps as unknown as { name_vi: string; requires_approval: boolean; roles: { name_vi: string } | null };
            const st = STEP_STATUS[s.status];
            return (
              <li key={s.step_no} className="grid gap-2 px-4 py-3 sm:grid-cols-[2rem_1fr_auto] sm:items-center">
                <span className="font-mono text-sm text-stone-400">{s.step_no}</span>
                <div>
                  <div className="font-medium">{ws.name_vi}{ws.requires_approval && <span className="ml-2 text-xs text-violet-700">cần duyệt</span>}</div>
                  <div className="text-xs text-stone-500">
                    Phụ trách: {ws.roles?.name_vi ?? "—"}
                    {s.completed_at && <> · xong {new Date(s.completed_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</>}
                  </div>
                  {s.reject_reason && <div className="text-xs text-red-700">Lý do từ chối: {s.reject_reason}</div>}
                  {s.note && <div className="text-xs text-stone-600">{s.note}</div>}
                </div>
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <span className={`rounded px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>
                  <StepControls projectId={p.id} stepNo={s.step_no} status={s.status} requiresApproval={ws.requires_approval} />
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {(approvals.data ?? []).some((a) => a.status !== "pending") && (
        <section className="card">
          <h2 className="font-semibold">Lịch sử phê duyệt</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {(approvals.data ?? []).filter((a) => a.status !== "pending").map((a) => {
              const dec = a.decider as unknown as { full_name: string } | null;
              return (
                <li key={a.id}>
                  Bước {a.step_no}: <b>{a.status === "approved" ? "Đã duyệt" : "Từ chối"}</b> bởi {dec?.full_name ?? "—"}
                  {a.decided_at && <> lúc {new Date(a.decided_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</>}
                  {a.comment && <> — {a.comment}</>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
