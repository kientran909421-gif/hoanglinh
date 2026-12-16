"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/labels";

export type PState = { error?: string; ok?: boolean };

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

export async function createPrice(_p: PState, fd: FormData): Promise<PState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "price.edit")) return { error: "Bạn không có quyền sửa thư viện đơn giá." };
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.valid_to && d.valid_to < d.valid_from) return { error: "Ngày hết hạn phải sau ngày áp dụng." };
  const supabase = await createClient();
  const { error } = await supabase.from("price_items").insert({
    org_id: user.orgId, category: d.category, name: d.name, spec: d.spec || null, brand: d.brand || null,
    supplier: d.supplier || null, unit: d.unit, unit_price: d.unit_price, region: d.region,
    valid_from: d.valid_from, valid_to: d.valid_to || null, source: d.source, note: d.note || null, created_by: user.id,
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/don-gia");
  return { ok: true };
}
