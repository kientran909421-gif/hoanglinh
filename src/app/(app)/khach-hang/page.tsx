import Link from "next/link";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CustomerForm } from "./customer-form";

export const metadata = { title: "Khách hàng" };

export default async function CustomersPage() {
  const user = await requireUser();
  if (!can(user, "customer.view")) return <p>Bạn không có quyền xem khách hàng.</p>;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("customers")
    .select("id, full_name, phone, address, lead_source, created_at, projects(id, code, name)")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Không tải được khách hàng: " + error.message);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Khách hàng</h1>
      {can(user, "customer.edit") && (
        <section className="card"><h2 className="mb-3 font-semibold">Thêm khách hàng</h2><CustomerForm /></section>
      )}
      <section className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-stone-500">
            <tr><th className="px-4 py-2">Họ tên</th><th className="px-4 py-2">Điện thoại</th><th className="px-4 py-2">Nguồn</th><th className="px-4 py-2">Dự án</th></tr>
          </thead>
          <tbody>
            {(data ?? []).length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-stone-500">Chưa có khách hàng.</td></tr>}
            {(data ?? []).map((c) => (
              <tr key={c.id} className="border-t border-stone-100">
                <td className="px-4 py-2 font-medium">{c.full_name}<div className="text-xs text-stone-500">{c.address}</div></td>
                <td className="px-4 py-2">{c.phone ? <a href={`tel:${c.phone}`} className="underline">{c.phone}</a> : "—"}</td>
                <td className="px-4 py-2">{c.lead_source ?? "—"}</td>
                <td className="px-4 py-2">
                  {(c.projects as { id: string; code: string }[]).map((p) => (
                    <Link key={p.id} href={`/du-an/${p.id}`} className="mr-2 font-mono text-xs underline">{p.code}</Link>
                  ))}
                  {can(user, "project.create") && (
                    <Link href={`/du-an/moi?khach=${c.id}`} className="text-xs text-blue-700 underline">+ Dự án</Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
