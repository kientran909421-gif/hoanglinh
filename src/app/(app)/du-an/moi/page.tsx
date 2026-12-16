import Link from "next/link";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ProjectForm } from "./project-form";

export const metadata = { title: "Dự án mới" };

export default async function NewProjectPage(props: PageProps<"/du-an/moi">) {
  const user = await requireUser();
  if (!can(user, "project.create")) return <p>Bạn không có quyền tạo dự án.</p>;
  const sp = await props.searchParams;
  const preselect = typeof sp.khach === "string" ? sp.khach : "";
  const supabase = await createClient();
  const { data: customers, error } = await supabase
    .from("customers").select("id, full_name, phone").is("deleted_at", null).order("full_name");
  if (error) throw new Error("Không tải được khách hàng: " + error.message);

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Dự án mới</h1>
      {(customers ?? []).length === 0 ? (
        <p className="card">Chưa có khách hàng. <Link href="/khach-hang" className="underline">Thêm khách hàng trước</Link>.</p>
      ) : (
        <section className="card"><ProjectForm customers={customers ?? []} preselect={preselect} /></section>
      )}
      <p className="text-xs text-stone-500">Mã dự án được cấp tự động theo dạng BN-năm-số thứ tự. Bước 1 &quot;Tạo dự án&quot; sẽ được đánh dấu hoàn thành và bước 2 bắt đầu.</p>
    </div>
  );
}
