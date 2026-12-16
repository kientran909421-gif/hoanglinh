import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayVN } from "@/lib/labels";
import { PriceTable } from "./price-table";

export const metadata = { title: "Thư viện đơn giá" };

export default async function PricesPage() {
  const user = await requireUser();
  if (!can(user, "price.view") && !can(user, "price.edit")) return <p>Bạn không có quyền xem đơn giá.</p>;
  const supabase = await createClient();
  const { data, error } = await supabase.from("price_items")
    .select("id, category, name, spec, brand, supplier, unit, unit_price, region, valid_from, valid_to, source, note")
    .order("category").order("name").order("valid_from", { ascending: false });
  if (error) throw new Error(error.message);
  const today = todayVN();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Thư viện đơn giá</h1>
      <p className="text-sm text-stone-600">Hệ thống không tự đặt giá. Mỗi đơn giá phải có nguồn (báo giá nhà cung cấp hoặc công bố giá của Sở Xây dựng Bắc Ninh) và thời hạn áp dụng. Giá hết hạn vẫn lưu để đối chiếu nhưng không được chọn cho dự toán mới. Sửa giá không làm thay đổi các báo giá đã lập (báo giá giữ giá tại thời điểm lập); đơn giá đã dùng trong báo giá thì không xoá được, hãy đặt ngày hết hạn.</p>
      <PriceTable today={today} editable={can(user, "price.edit")} rows={(data ?? []).map((p) => ({
        id: p.id, category: p.category, name: p.name, spec: p.spec ?? "", brand: p.brand ?? "", supplier: p.supplier ?? "", unit: p.unit,
        unit_price: String(Number(p.unit_price)), region: p.region, valid_from: p.valid_from, valid_to: p.valid_to ?? "", source: p.source, note: p.note ?? "",
      }))} />
    </div>
  );
}
