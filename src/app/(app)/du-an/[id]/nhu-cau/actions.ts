"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { runCustomerAgent, loadCustomerContext } from "@/lib/ai/customer-agent";
import { aiConfigured } from "@/lib/ai/client";
import { friendlyDbError } from "@/lib/labels";

export type AgentState = { error?: string; ok?: boolean };

const msgSchema = z.object({
  project_id: z.string().uuid(),
  text: z.string().trim().max(8000, "Nội dung quá dài (tối đa 8000 ký tự)"),
  images: z.string().max(4000).default("[]"),
});
const imagesSchema = z.array(z.string().max(300)).max(6, "Tối đa 6 ảnh mỗi lần");

export async function sendToCustomerAgent(_p: AgentState, fd: FormData): Promise<AgentState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "requirement.edit")) return { error: "Bạn không có quyền phỏng vấn nhu cầu." };
  if (!aiConfigured()) return { error: "Chưa cấu hình khóa Claude API (ANTHROPIC_API_KEY) trên máy chủ." };
  const parsed = msgSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  let images: string[];
  try {
    const im = imagesSchema.safeParse(JSON.parse(parsed.data.images || "[]"));
    if (!im.success) return { error: im.error.issues[0].message };
    images = im.data;
  } catch { return { error: "Danh sách ảnh không hợp lệ." }; }
  if (parsed.data.text.length < 2 && images.length === 0) return { error: "Nhập ghi chú, đọc bằng giọng nói hoặc chọn ảnh ghi chú." };
  const supabase = await createClient();
  const r = await runCustomerAgent({ supabase, projectId: parsed.data.project_id, orgId: user.orgId, userId: user.id, text: parsed.data.text, imagePaths: images });
  revalidatePath(`/du-an/${parsed.data.project_id}/nhu-cau`);
  return r.error ? { error: r.error } : { ok: true };
}

const manualSchema = z.object({
  project_id: z.string().uuid(),
  item_code: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1, "Nhập giá trị").max(2000),
});

// Chế độ nhập tay: nhân viên ghi thẳng thông tin khách cung cấp (thay bản hiện có nếu có).
export async function saveManualFact(_p: AgentState, fd: FormData): Promise<AgentState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "requirement.edit")) return { error: "Bạn không có quyền nhập nhu cầu." };
  const parsed = manualSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { project_id, item_code, value } = parsed.data;
  const supabase = await createClient();
  const ctx = await loadCustomerContext(supabase, project_id, user.orgId);
  if (!ctx) return { error: "Chưa có checklist nhu cầu." };
  const item = ctx.items.find((i) => i.code === item_code);
  if (!item) return { error: "Mục không có trong checklist." };
  let requirementId = ctx.requirementId;
  if (!requirementId) {
    const { data, error } = await supabase.from("requirements").insert({ project_id, template_id: ctx.templateId, created_by: user.id }).select("id").single();
    if (error) return { error: friendlyDbError(error.message) };
    requirementId = data.id;
  }
  const cur = ctx.facts.filter((f) => f.item_code === item_code);
  const prev = cur.find((f) => f.source !== "ai_de_xuat") ?? cur[0];
  const { error } = await supabase.from("facts").insert({
    project_id, requirement_id: requirementId, item_code, value, unit: item.unit,
    source: "khach_cung_cap", verify: "chua_xac_minh", supersedes: prev?.id ?? null, created_by: user.id,
    note: "Nhân viên nhập tay",
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${project_id}/nhu-cau`);
  return { ok: true };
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
