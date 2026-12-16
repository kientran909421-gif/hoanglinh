"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { runCustomerAgent } from "@/lib/ai/customer-agent";
import { aiConfigured } from "@/lib/ai/client";
import { friendlyDbError } from "@/lib/labels";

export type AgentState = { error?: string; ok?: boolean };

const msgSchema = z.object({
  project_id: z.string().uuid(),
  text: z.string().trim().min(2, "Nhập nội dung").max(8000, "Nội dung quá dài (tối đa 8000 ký tự)"),
});

export async function sendToCustomerAgent(_p: AgentState, fd: FormData): Promise<AgentState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "requirement.edit")) return { error: "Bạn không có quyền phỏng vấn nhu cầu." };
  if (!aiConfigured()) return { error: "Chưa cấu hình khóa Claude API (ANTHROPIC_API_KEY) trên máy chủ." };
  const parsed = msgSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const r = await runCustomerAgent({ supabase, projectId: parsed.data.project_id, orgId: user.orgId, userId: user.id, text: parsed.data.text });
  revalidatePath(`/du-an/${parsed.data.project_id}/nhu-cau`);
  return r.error ? { error: r.error } : { ok: true };
}

const confirmSchema = z.object({
  project_id: z.string().uuid(),
  fact_id: z.string().uuid(),
  value: z.string().trim().min(1, "Nhập giá trị").max(2000),
});

// Nhân viên xác nhận (hoặc sửa) đề xuất của AI: tạo bản ghi mới nguồn "khách cung cấp", thay thế đề xuất cũ.
export async function confirmFact(_p: AgentState, fd: FormData): Promise<AgentState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "requirement.edit")) return { error: "Bạn không có quyền xác nhận." };
  const parsed = confirmSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data: old, error: e1 } = await supabase.from("facts")
    .select("id, project_id, requirement_id, item_code, unit, value").eq("id", parsed.data.fact_id).maybeSingle();
  if (e1 || !old) return { error: "Không tìm thấy đề xuất." };
  const edited = parsed.data.value !== (typeof old.value === "string" ? old.value : JSON.stringify(old.value));
  const { error } = await supabase.from("facts").insert({
    project_id: old.project_id, requirement_id: old.requirement_id, item_code: old.item_code,
    value: parsed.data.value, unit: old.unit, source: "khach_cung_cap", verify: "chua_xac_minh",
    supersedes: old.id, created_by: user.id,
    note: edited ? "Nhân viên sửa lại theo lời khách" : "Nhân viên xác nhận khách đã nói",
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${parsed.data.project_id}/nhu-cau`);
  return { ok: true };
}
