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
  const parsed = manualSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { project_id, item_code, value } = parsed.data;
  return saveManualEntries(project_id, [{ item_code, value }]);
}

// Lưu nhiều mục một lần (nút "Lưu tất cả" ở chế độ nhập tay)
export async function saveManualFacts(_p: AgentState, fd: FormData): Promise<AgentState & { saved?: number }> {
  const parsed = z.object({ project_id: z.string().uuid(), entries: z.string().max(100_000) }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: "Dữ liệu không hợp lệ." };
  let entries: { item_code: string; value: string }[];
  try {
    const e = z.array(z.object({ item_code: z.string().trim().min(1).max(100), value: z.string().trim().max(2000) })).max(200).safeParse(JSON.parse(parsed.data.entries));
    if (!e.success) return { error: "Dữ liệu không hợp lệ." };
    entries = e.data.filter((x) => x.value);
  } catch { return { error: "Dữ liệu không hợp lệ." }; }
  if (!entries.length) return { error: "Chưa có mục nào thay đổi." };
  const r = await saveManualEntries(parsed.data.project_id, entries);
  return r.error ? r : { ok: true, saved: entries.length };
}

async function saveManualEntries(project_id: string, entries: { item_code: string; value: string }[]): Promise<AgentState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "requirement.edit")) return { error: "Bạn không có quyền nhập nhu cầu." };
  const supabase = await createClient();
  const ctx = await loadCustomerContext(supabase, project_id, user.orgId);
  if (!ctx) return { error: "Chưa có checklist nhu cầu." };
  const byCode = new Map(ctx.items.map((i) => [i.code, i]));
  const bad = entries.find((e) => !byCode.has(e.item_code));
  if (bad) return { error: `Mục ${bad.item_code} không có trong checklist.` };
  let requirementId = ctx.requirementId;
  if (!requirementId) {
    const { data, error } = await supabase.from("requirements").insert({ project_id, template_id: ctx.templateId, created_by: user.id }).select("id").single();
    if (error) return { error: friendlyDbError(error.message) };
    requirementId = data.id;
  }
  const rows = entries.map(({ item_code, value }) => {
    const cur = ctx.facts.filter((f) => f.item_code === item_code);
    const prev = cur.find((f) => f.source !== "ai_de_xuat") ?? cur[0];
    return {
      project_id, requirement_id: requirementId, item_code, value, unit: byCode.get(item_code)!.unit,
      source: "khach_cung_cap", verify: "chua_xac_minh", supersedes: prev?.id ?? null, created_by: user.id,
      note: "Nhân viên nhập tay",
    };
  });
  const { error } = await supabase.from("facts").insert(rows);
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
