import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Tổng quan" };

const PHASES: Record<string, string> = {
  tiep_nhan: "Tiếp nhận",
  khao_sat: "Đang khảo sát",
  phuong_an: "Đang phác thảo",
  bao_gia: "Đang báo giá",
  thiet_ke: "Đang thiết kế chi tiết",
  xuat_ho_so: "Xuất hồ sơ",
  hoan_thanh: "Hoàn thành",
};

export default async function DashboardPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_progress")
    .select("project_id, code, name, phase, current_step, current_step_name, current_status, waiting_approval, overdue_count")
    .order("created_at", { ascending: false });
  if (error) throw new Error("Không tải được danh sách dự án: " + error.message);

  const rows = data ?? [];
  const count = (phase: string) => rows.filter((r) => r.phase === phase).length;
  const stats = [
    { label: "Tổng dự án", value: rows.length },
    { label: "Đang khảo sát", value: count("khao_sat") },
    { label: "Đang phác thảo", value: count("phuong_an") },
    { label: "Đang báo giá", value: count("bao_gia") },
    { label: "Thiết kế chi tiết", value: count("thiet_ke") },
    { label: "Chờ duyệt", value: rows.filter((r) => r.waiting_approval).length },
    { label: "Việc quá hạn", value: rows.reduce((s, r) => s + Number(r.overdue_count ?? 0), 0) },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Chào {user.fullName}</h1>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {stats.map((s) => (
          <div key={s.label} className="card">
            <div className="text-xs text-stone-500">{s.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</div>
          </div>
        ))}
      </section>
      <section className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-stone-500">
            <tr>
              <th className="px-4 py-2 font-medium">Mã</th>
              <th className="px-4 py-2 font-medium">Dự án</th>
              <th className="px-4 py-2 font-medium">Giai đoạn</th>
              <th className="px-4 py-2 font-medium">Bước hiện tại</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={4} className="px-4 py-6 text-center text-stone-500">Chưa có dự án nào.</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.project_id} className="border-t border-stone-100">
                <td className="px-4 py-2 font-mono text-xs">{r.code}</td>
                <td className="px-4 py-2">{r.name}</td>
                <td className="px-4 py-2">{PHASES[r.phase as string] ?? r.phase}</td>
                <td className="px-4 py-2">
                  {r.current_step ? `${r.current_step}. ${r.current_step_name}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
