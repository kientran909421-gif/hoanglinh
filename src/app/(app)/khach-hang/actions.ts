"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/labels";

const schema = z.object({
  full_name: z.string().trim().min(2, "Nhập họ tên khách hàng"),
  phone: z.string().trim().regex(/^[0-9+ .-]{8,15}$/, "Số điện thoại không hợp lệ").or(z.literal("")),
  email: z.string().trim().email("Email không hợp lệ").or(z.literal("")),
  address: z.string().trim().max(300),
  lead_source: z.string().trim().max(100),
  note: z.string().trim().max(2000),
});

export type FormState = { error?: string; ok?: boolean };

export async function createCustomer(_p: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "customer.edit")) return { error: "Bạn không có quyền thêm khách hàng." };
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("customers").insert({
    org_id: user.orgId,
    full_name: d.full_name,
    phone: d.phone || null,
    email: d.email || null,
    address: d.address || null,
    lead_source: d.lead_source || null,
    note: d.note || null,
    created_by: user.id,
  });
  if (error) {
    console.error("[customers] tạo thất bại", error);
    return { error: friendlyDbError(error.message) };
  }
  revalidatePath("/khach-hang");
  return { ok: true };
}
