"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/labels";

const schema = z.object({
  category: z.enum(["vat_lieu", "nhan_cong", "may_thi_cong", "thiet_bi", "van_chuyen", "khac"]),
  name: z.string().trim().min(2, "Nhập tên vật tư/công việc"),
  spec: z.string().trim().max(300),
  brand: z.string().trim().max(100),
  supplier: z.string().trim().max(200),
  unit: z.string().trim().min(1, "Nhập đơn vị tính").max(30),
  unit_price: z.string().trim().transform((s) => Number(s.replace(/[.\s]/g, "").replace(",", "."))).pipe(z.number().nonnegative("Đơn giá không hợp lệ").finite()),
  region: z.string().trim().min(2).max(100),
  valid_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Chọn ngày áp dụng"),
  valid_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  source: z.string().trim().min(5, "Ghi rõ nguồn giá (báo giá NCC số…, công bố giá Sở XD Bắc Ninh tháng…)"),
  note: z.string().trim().max(1000),
});

// Lưu hàng loạt từ bảng: thêm dòng mới, sửa dòng cũ, xoá dòng chưa dùng.
export type BatchState = { error?: string; ok?: boolean; msg?: string; rowErrors?: Record<string, string> };
const rowSchema = schema.extend({ key: z.string().min(1).max(60), id: z.string().uuid().or(z.literal("")) });

export async function savePrices(_p: BatchState, fd: FormData): Promise<BatchState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "price.edit")) return { error: "Bạn không có quyền sửa thư viện đơn giá." };
  let rows: unknown[] = [], deletes: unknown[] = [];
  try {
    rows = JSON.parse(String(fd.get("rows") ?? "[]"));
    deletes = JSON.parse(String(fd.get("deletes") ?? "[]"));
  } catch { return { error: "Dữ liệu gửi lên không hợp lệ." }; }
  if (!Array.isArray(rows) || !Array.isArray(deletes) || rows.length + deletes.length === 0) return { error: "Chưa có thay đổi nào." };
  if (rows.length > 300 || deletes.length > 300) return { error: "Mỗi lần lưu tối đa 300 dòng." };
  const delIds = z.array(z.string().uuid()).safeParse(deletes);
  if (!delIds.success) return { error: "Danh sách xoá không hợp lệ." };

  // Kiểm tra từng dòng, gom lỗi theo dòng để hiển thị ngay tại chỗ
  const rowErrors: Record<string, string> = {};
  const valid: z.infer<typeof rowSchema>[] = [];
  for (const r of rows) {
    const key = typeof (r as { key?: unknown })?.key === "string" ? (r as { key: string }).key : "?";
    const p = rowSchema.safeParse(r);
    if (!p.success) { rowErrors[key] = p.error.issues[0].message; continue; }
    if (p.data.valid_to && p.data.valid_to < p.data.valid_from) { rowErrors[key] = "Ngày hết hạn phải sau ngày áp dụng."; continue; }
    valid.push(p.data);
  }
  if (Object.keys(rowErrors).length) return { error: `Có ${Object.keys(rowErrors).length} dòng chưa hợp lệ, xem chữ đỏ dưới dòng đó.`, rowErrors };

  const supabase = await createClient();
  // Đơn giá đã dùng trong bảng khối lượng thì không xoá (để còn đối chiếu); hướng dẫn đặt ngày hết hạn.
  const blocked = new Set<string>();
  for (const id of delIds.data) {
    const [{ count: a }, { count: b }] = await Promise.all([
      supabase.from("boq_lines").select("id", { count: "exact", head: true }).eq("price_item_id", id),
      supabase.from("boq_lines").select("id", { count: "exact", head: true }).filter("cost_parts", "cs", JSON.stringify([{ price_item_id: id }])),
    ]);
    if ((a ?? 0) + (b ?? 0) > 0) blocked.add(id);
  }

  const fields = (d: z.infer<typeof rowSchema>) => ({
    category: d.category, name: d.name, spec: d.spec || null, brand: d.brand || null, supplier: d.supplier || null,
    unit: d.unit, unit_price: d.unit_price, region: d.region, valid_from: d.valid_from, valid_to: d.valid_to || null,
    source: d.source, note: d.note || null,
  });
  let added = 0, updated = 0, removed = 0;
  const inserts = valid.filter((d) => !d.id).map((d) => ({ ...fields(d), org_id: user.orgId, created_by: user.id }));
  if (inserts.length) {
    const { error } = await supabase.from("price_items").insert(inserts);
    if (error) return { error: friendlyDbError(error.message) };
    added = inserts.length;
  }
  for (const d of valid.filter((d) => d.id)) {
    const { error, count } = await supabase.from("price_items").update(fields(d), { count: "exact" }).eq("id", d.id);
    if (error) { rowErrors[d.key] = friendlyDbError(error.message); continue; }
    if (count) updated++;
  }
  const toDelete = delIds.data.filter((id) => !blocked.has(id));
  if (toDelete.length) {
    const { error, count } = await supabase.from("price_items").delete({ count: "exact" }).in("id", toDelete);
    if (error) return { error: friendlyDbError(error.message) };
    removed = count ?? 0;
  }
  revalidatePath("/don-gia");
  const parts = [added && `thêm ${added}`, updated && `sửa ${updated}`, removed && `xoá ${removed}`].filter(Boolean).join(", ");
  const warn = blocked.size ? ` ${blocked.size} dòng không xoá được vì đã dùng trong báo giá: hãy đặt ngày "Hết hạn" thay vì xoá.` : "";
  if (Object.keys(rowErrors).length) return { error: `Đã lưu một phần (${parts || "không có"}). Một số dòng lỗi.${warn}`, rowErrors };
  return { ok: true, msg: `Đã lưu: ${parts || "không có thay đổi"}.${warn}` };
}
