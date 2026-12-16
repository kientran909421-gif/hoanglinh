import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SeedButton } from "./seed-button";

export const metadata = { title: "Cài đặt" };

export default async function SettingsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ count: tplCount }, { count: wiCount }] = await Promise.all([
    supabase.from("checklist_templates").select("id", { count: "exact", head: true }),
    supabase.from("work_items").select("id", { count: "exact", head: true }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Cài đặt</h1>
      <section className="card space-y-3">
        <h2 className="font-semibold">Mẫu nghiệp vụ</h2>
        <p className="text-sm text-stone-600">
          Hiện có {tplCount ?? 0} checklist và {wiCount ?? 0} công việc trong danh mục.
          Mẫu mặc định gồm checklist khảo sát 5 nhóm A–E, checklist phỏng vấn khách và danh mục công việc 16 nhóm.
          Nạp lại chỉ thêm phần còn thiếu, không ghi đè phần công ty đã sửa.
        </p>
        {user.role === "owner" ? (
          <SeedButton />
        ) : (
          <p className="text-sm text-stone-500">Chỉ chủ doanh nghiệp được nạp mẫu.</p>
        )}
      </section>
    </div>
  );
}
