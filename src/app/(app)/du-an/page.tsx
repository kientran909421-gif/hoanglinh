import Link from "next/link";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STEP_STATUS, BUILDING_TYPES } from "@/lib/labels";

export const metadata = { title: "Dự án" };

export default async function ProjectsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_progress")
    .select("project_id, code, name, building_type, current_step, current_step_name, current_status, waiting_approval, overdue_count, created_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error("Không tải được dự án: " + error.message);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Dự án</h1>
        {can(user, "project.create") && <Link href="/du-an/moi" className="btn-primary">+ Dự án mới</Link>}
      </div>
      <section className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-stone-500">
            <tr><th className="px-4 py-2">Mã</th><th className="px-4 py-2">Dự án</th><th className="px-4 py-2">Bước hiện tại</th><th className="px-4 py-2">Trạng thái</th></tr>
          </thead>
          <tbody>
            {(data ?? []).length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-stone-500">Chưa có dự án.</td></tr>}
            {(data ?? []).map((p) => {
              const st = p.current_status ? STEP_STATUS[p.current_status] : null;
              return (
                <tr key={p.project_id} className="border-t border-stone-100">
                  <td className="px-4 py-2 font-mono text-xs"><Link href={`/du-an/${p.project_id}`} className="underline">{p.code}</Link></td>
                  <td className="px-4 py-2"><Link href={`/du-an/${p.project_id}`} className="font-medium">{p.name}</Link><div className="text-xs text-stone-500">{BUILDING_TYPES[p.building_type]}</div></td>
                  <td className="px-4 py-2">{p.current_step ? `${p.current_step}. ${p.current_step_name}` : "Đã xong"}</td>
                  <td className="px-4 py-2 space-x-1">
                    {st && <span className={`rounded px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>}
                    {p.waiting_approval && <span className="rounded bg-violet-50 px-2 py-0.5 text-xs text-violet-800">Có mục chờ duyệt</span>}
                    {p.overdue_count > 0 && <span className="rounded bg-red-50 px-2 py-0.5 text-xs text-red-800">{p.overdue_count} quá hạn</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
