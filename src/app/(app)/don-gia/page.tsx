import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PRICE_CATEGORIES, vnd } from "@/lib/labels";
import { PriceForm } from "./price-form";

export const metadata = { title: "Thư viện đơn giá" };

export default async function PricesPage() {
  const user = await requireUser();
  if (!can(user, "price.view") && !can(user, "price.edit")) return <p>Bạn không có quyền xem đơn giá.</p>;
  const supabase = await createClient();
  const { data, error } = await supabase.from("price_items")
    .select("id, category, name, spec, brand, supplier, unit, unit_price, region, valid_from, valid_to, source")
    .order("category").order("name").order("valid_from", { ascending: false });
  if (error) throw new Error(error.message);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Thư viện đơn giá</h1>
      <p className="text-sm text-stone-600">Hệ thống không tự đặt giá. Mỗi đơn giá phải có nguồn (báo giá nhà cung cấp hoặc công bố giá của Sở Xây dựng Bắc Ninh) và thời hạn áp dụng. Giá hết hạn vẫn lưu để đối chiếu nhưng không được chọn cho dự toán mới.</p>
      {can(user, "price.edit") && <section className="card"><h2 className="mb-3 font-semibold">Thêm đơn giá</h2><PriceForm today={today} /></section>}
      <section className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-stone-500">
            <tr><th className="px-3 py-2">Nhóm</th><th className="px-3 py-2">Tên / quy cách</th><th className="px-3 py-2">ĐVT</th><th className="px-3 py-2 text-right">Đơn giá</th><th className="px-3 py-2">Hiệu lực</th><th className="px-3 py-2">Nguồn</th></tr>
          </thead>
          <tbody>
            {(data ?? []).length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-stone-500">Chưa có đơn giá nào. Nhập từ báo giá nhà cung cấp hoặc công bố giá.</td></tr>}
            {(data ?? []).map((p) => {
              const expired = p.valid_to && p.valid_to < today;
              return (
                <tr key={p.id} className={`border-t border-stone-100 ${expired ? "text-stone-400" : ""}`}>
                  <td className="px-3 py-2">{PRICE_CATEGORIES[p.category]}</td>
                  <td className="px-3 py-2">{p.name}<div className="text-xs text-stone-500">{[p.spec, p.brand, p.supplier].filter(Boolean).join(" · ")}</div></td>
                  <td className="px-3 py-2">{p.unit}</td>
                  <td className="px-3 py-2 text-right font-mono">{vnd(Number(p.unit_price))}</td>
                  <td className="px-3 py-2 text-xs">{new Date(p.valid_from).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}{p.valid_to ? ` – ${new Date(p.valid_to).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` : ""}{expired && " (hết hạn)"}<div>{p.region}</div></td>
                  <td className="px-3 py-2 text-xs">{p.source}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
