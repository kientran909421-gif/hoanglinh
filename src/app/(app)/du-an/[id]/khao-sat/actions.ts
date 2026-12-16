"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError } from "@/lib/labels";
import { aiConfigured } from "@/lib/ai/client";
import { runSurveyCheck } from "@/lib/ai/survey-check";

export type SState = { error?: string; ok?: boolean; message?: string };

export async function createSurvey(_p: SState, fd: FormData): Promise<SState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "survey.edit")) return { error: "Bạn không có quyền khảo sát." };
  const pid = z.string().uuid().safeParse(fd.get("project_id"));
  if (!pid.success) return { error: "Dự án không hợp lệ." };
  const supabase = await createClient();
  const { data: tpl } = await supabase.from("checklist_templates").select("id")
    .eq("org_id", user.orgId).eq("kind", "survey").eq("active", true).order("version", { ascending: false }).limit(1).maybeSingle();
  if (!tpl) return { error: "Chưa có mẫu phiếu khảo sát. Chủ doanh nghiệp vào Cài đặt → Nạp mẫu mặc định." };
  const { data, error } = await supabase.from("surveys")
    .insert({ project_id: pid.data, template_id: tpl.id, surveyor_id: user.id }).select("id").single();
  if (error) return { error: friendlyDbError(error.message) };
  redirect(`/du-an/${pid.data}/khao-sat/${data.id}`);
}

export async function aiCheckSurvey(_p: SState, fd: FormData): Promise<SState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "survey.edit")) return { error: "Bạn không có quyền khảo sát." };
  if (!aiConfigured()) return { error: "Chưa cấu hình khóa Claude API trên máy chủ." };
  const ids = z.object({ project_id: z.string().uuid(), survey_id: z.string().uuid() }).safeParse(Object.fromEntries(fd));
  if (!ids.success) return { error: "Dữ liệu không hợp lệ." };
  const supabase = await createClient();
  const r = await runSurveyCheck({ supabase, projectId: ids.data.project_id, surveyId: ids.data.survey_id, userId: user.id });
  revalidatePath(`/du-an/${ids.data.project_id}/khao-sat/${ids.data.survey_id}`);
  return r.error ? { error: r.error } : { ok: true, message: r.summary };
}
