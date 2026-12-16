"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError, todayVN } from "@/lib/labels";

export type ActionState = { error?: string; ok?: boolean };

const projectSchema = z.object({
  customer_id: z.string().uuid("Chọn khách hàng"),
  name: z.string().trim().min(3, "Nhập tên dự án"),
  site_address: z.string().trim().min(5, "Nhập địa chỉ công trình"),
  building_type: z.enum(["nha_pho", "biet_thu", "nha_vuon", "khac"]),
});

// Mã dự án: BN-<năm>-<số thứ tự 3 chữ số>, thử lại nếu trùng do tạo đồng thời.
async function nextCode(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string) {
  const prefix = `BN-${todayVN().slice(0, 4)}-`;
  const { data, error } = await supabase
    .from("projects").select("code").eq("org_id", orgId).like("code", `${prefix}%`)
    .order("code", { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  const last = data?.[0]?.code ? parseInt(data[0].code.slice(prefix.length), 10) : 0;
  return `${prefix}${String((Number.isFinite(last) ? last : 0) + 1).padStart(3, "0")}`;
}

export async function createProject(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "project.create")) return { error: "Bạn không có quyền tạo dự án." };
  const parsed = projectSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  let id: string | null = null;
  for (let attempt = 0; attempt < 3 && !id; attempt++) {
    const code = await nextCode(supabase, user.orgId);
    const { data, error } = await supabase.from("projects").insert({
      ...parsed.data, org_id: user.orgId, code, manager_id: user.id, created_by: user.id,
    }).select("id").single();
    if (!error) id = data.id;
    else if (!/duplicate key/i.test(error.message)) {
      console.error("[projects] tạo thất bại", error);
      return { error: friendlyDbError(error.message) };
    }
  }
  if (!id) return { error: "Không cấp được mã dự án, hãy thử lại." };
  revalidatePath("/du-an");
  redirect(`/du-an/${id}`);
}

const stepSchema = z.object({
  project_id: z.string().uuid(),
  step_no: z.coerce.number().int().min(1).max(18),
  status: z.enum(["in_progress", "waiting_info", "completed", "needs_revision"]),
  note: z.string().trim().max(1000).optional(),
});

export async function setStepStatus(_p: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = stepSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_step_status", {
    p_project: d.project_id, p_step: d.step_no, p_status: d.status, p_note: d.note || null,
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${d.project_id}`);
  return { ok: true };
}

const reqSchema = z.object({
  project_id: z.string().uuid(),
  step_no: z.coerce.number().int().min(1).max(18),
  note: z.string().trim().max(1000).optional(),
});

export async function requestApproval(_p: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = reqSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_approval", {
    p_project: d.project_id, p_step: d.step_no, p_note: d.note || null,
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${d.project_id}`);
  return { ok: true };
}

const decideSchema = z.object({
  project_id: z.string().uuid(),
  approval_id: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  comment: z.string().trim().max(1000).optional(),
});

export async function decideApproval(_p: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = decideSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.decision === "reject" && !d.comment) return { error: "Cần ghi lý do khi từ chối." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_approval", {
    p_approval: d.approval_id, p_approve: d.decision === "approve", p_comment: d.comment || null,
  });
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${d.project_id}`);
  revalidatePath("/");
  return { ok: true };
}

const editSchema = projectSchema.extend({ id: z.string().uuid() });

export async function updateProject(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "project.edit")) return { error: "Bạn không có quyền sửa dự án." };
  const parsed = editSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { id, ...d } = parsed.data;
  const supabase = await createClient();
  const { error, count } = await supabase.from("projects").update(d, { count: "exact" }).eq("id", id);
  if (error) return { error: friendlyDbError(error.message) };
  if (!count) return { error: "Không sửa được: bạn không phụ trách dự án này." };
  revalidatePath(`/du-an/${id}`);
  revalidatePath("/du-an");
  return { ok: true };
}

export async function deleteProject(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "owner") return { error: "Chỉ chủ doanh nghiệp được xoá dự án." };
  const id = z.string().uuid().safeParse(fd.get("id"));
  if (!id.success) return { error: "Dự án không hợp lệ." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_project", { p_project: id.data, p_confirm_code: String(fd.get("confirm") ?? "") });
  if (error) return { error: friendlyDbError(error.message) };
  console.info("[projects] đã xoá", id.data, "bởi", user.id);
  revalidatePath("/du-an");
  revalidatePath("/");
  redirect("/du-an?da-xoa=1");
}
