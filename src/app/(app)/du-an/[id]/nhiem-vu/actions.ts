"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { aiConfigured } from "@/lib/ai/client";
import { runBriefAgent } from "@/lib/ai/brief-agent";
import { friendlyDbError } from "@/lib/labels";

export type BrState = { error?: string; ok?: boolean };

export async function generateBrief(_p: BrState, fd: FormData): Promise<BrState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "brief.edit")) return { error: "Bạn không có quyền lập nhiệm vụ thiết kế." };
  if (!aiConfigured()) return { error: "Chưa cấu hình khóa Claude API trên máy chủ." };
  const pid = z.string().uuid().safeParse(fd.get("project_id"));
  if (!pid.success) return { error: "Dự án không hợp lệ." };
  const supabase = await createClient();
  const r = await runBriefAgent({ supabase, projectId: pid.data, userId: user.id });
  revalidatePath(`/du-an/${pid.data}/nhiem-vu`);
  return r.error ? { error: r.error } : { ok: true };
}

// KTS sửa: lưu thành phiên bản mới, giữ nguyên bản cũ.
export async function saveBrief(_p: BrState, fd: FormData): Promise<BrState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "brief.edit")) return { error: "Bạn không có quyền sửa." };
  const d = z.object({ project_id: z.string().uuid(), text: z.string().trim().min(20, "Nội dung quá ngắn").max(60000) }).safeParse(Object.fromEntries(fd));
  if (!d.success) return { error: d.error.issues[0].message };
  const supabase = await createClient();
  const { data: last } = await supabase.from("design_briefs").select("version").eq("project_id", d.data.project_id).order("version", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("design_briefs").insert({
    project_id: d.data.project_id, version: (last?.version ?? 0) + 1, created_by: user.id,
    content: { text: d.data.text, generated_by: "human", edited_by: user.fullName },
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${d.data.project_id}/nhiem-vu`);
  return { ok: true };
}
