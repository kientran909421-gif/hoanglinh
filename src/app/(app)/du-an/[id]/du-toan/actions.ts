"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { friendlyDbError, todayVN } from "@/lib/labels";
import quoteTemplate from "@/data/defaults/quote-template.json";
import { quoteStage } from "@/lib/estimate";

export type BState = { error?: string; ok?: boolean };
const uuid = z.string().uuid();

export async function createBoq(_p: BState, fd: FormData): Promise<BState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "boq.edit")) return { error: "Bạn không có quyền lập dự toán." };
  const pid = uuid.safeParse(fd.get("project_id"));
  if (!pid.success) return { error: "Dự án không hợp lệ." };
  const supabase = await createClient();
  const { data: wi, error: e0 } = await supabase.from("work_items").select("id, code, name, group_no, unit, formula, params").eq("active", true).order("code");
  if (e0) return { error: e0.message };
  if (!wi?.length) return { error: "Chưa có danh mục công việc. Chủ doanh nghiệp vào Cài đặt → Nạp mẫu mặc định." };
  const { data: last } = await supabase.from("boqs").select("id, version").eq("project_id", pid.data).order("version", { ascending: false }).limit(1).maybeSingle();
  if (last) {
    // Bảng mới chỉ được lập khi báo giá của bảng hiện tại đã duyệt (vd. lập lại theo bản vẽ kỹ thuật)
    const { data: lq } = await supabase.from("quotes").select("status").eq("boq_id", last.id).order("version", { ascending: false }).limit(1).maybeSingle();
    if (!lq || lq.status === "draft" || lq.status === "for_review") return { error: "Bảng khối lượng hiện tại vẫn đang soạn hoặc chờ duyệt; sửa trực tiếp trên bảng đó." };
  }
  const { data: boq, error: e1 } = await supabase.from("boqs").insert({ project_id: pid.data, version: (last?.version ?? 0) + 1, created_by: user.id }).select("id").single();
  if (e1) return { error: friendlyDbError(e1.message) };
  let rows: Record<string, unknown>[];
  if (last) {
    // Chép từ bảng trước: QS chỉ cần cập nhật khối lượng/nguồn theo bản vẽ, phần chênh lệch hiện ở mục đối chiếu
    const { data: old, error: eo } = await supabase.from("boq_lines").select("work_item_id, code, name, group_no, unit, formula, params, quantity, quantity_source, drawing_ref, price_item_id, unit_price, cost_parts, norm_source, note, sort").eq("boq_id", last.id);
    if (eo) return { error: friendlyDbError(eo.message) };
    rows = (old ?? []).map((l) => ({ ...l, boq_id: boq.id }));
  } else {
    rows = wi.map((w, i) => ({
      boq_id: boq.id, work_item_id: w.id, code: w.code, name: w.name, group_no: w.group_no, unit: w.unit,
      formula: w.formula, params: {}, quantity: 0, sort: i,
    }));
  }
  const { error: e2 } = await supabase.from("boq_lines").insert(rows);
  if (e2) return { error: friendlyDbError(e2.message) };
  revalidatePath(`/du-an/${pid.data}/du-toan`);
  return { ok: true };
}

const lineSchema = z.object({
  project_id: uuid, line_id: uuid,
  quantity: z.coerce.number().nonnegative("Khối lượng không âm").finite(),
  params: z.string().max(4000),
  quantity_source: z.string().trim().max(300),
  drawing_ref: z.string().trim().max(200),
  price_item_id: uuid.or(z.literal("")),
  note: z.string().trim().max(500),
  parts: z.string().max(8000).default("[]"),
  norm_source: z.string().trim().max(300).default(""),
});
const partSchema = z.array(z.object({
  kind: z.enum(["vl", "nc", "may"]),
  price_item_id: uuid,
  coef: z.coerce.number().positive("Hệ số hao phí phải lớn hơn 0").finite(),
})).max(30);
export type CostPart = { kind: "vl" | "nc" | "may"; price_item_id: string; name: string; unit: string; coef: number; unit_price: number; source: string };

export async function saveLine(_p: BState, fd: FormData): Promise<BState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "boq.edit")) return { error: "Bạn không có quyền lập dự toán." };
  const parsed = lineSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.quantity > 0 && !d.quantity_source) return { error: "Ghi nguồn khối lượng (bản vẽ, số liệu khảo sát…)." };
  let params: Record<string, number> = {};
  try { params = JSON.parse(d.params || "{}"); } catch { return { error: "Tham số không hợp lệ." }; }
  let partsIn: z.infer<typeof partSchema>;
  try {
    const pp = partSchema.safeParse(JSON.parse(d.parts || "[]"));
    if (!pp.success) return { error: pp.error.issues[0].message };
    partsIn = pp.data;
  } catch { return { error: "Thành phần đơn giá không hợp lệ." }; }
  const supabase = await createClient();
  let unit_price: number | null = null;
  const cost_parts: CostPart[] = [];
  if (partsIn.length > 0) {
    // Tách đơn giá: Σ hệ số hao phí × đơn giá thư viện (chụp lại giá lúc chọn)
    if (d.price_item_id) return { error: "Chọn hoặc đơn giá gộp, hoặc tách thành phần, không chọn cả hai." };
    if (partsIn.some((p) => p.coef !== 1) && !d.norm_source) return { error: "Ghi nguồn định mức hao phí (vd. Định mức 12/2021/TT-BXD mã …, hoặc định mức nội bộ công ty)." };
    const today = todayVN();
    const { data: pis, error: pe } = await supabase.from("price_items").select("id, name, unit, unit_price, source, valid_to").in("id", [...new Set(partsIn.map((p) => p.price_item_id))]);
    if (pe) return { error: friendlyDbError(pe.message) };
    const byId = new Map((pis ?? []).map((p) => [p.id, p]));
    for (const p of partsIn) {
      const pi = byId.get(p.price_item_id);
      if (!pi) return { error: "Không tìm thấy đơn giá thành phần." };
      if (pi.valid_to && pi.valid_to < today) return { error: `Đơn giá "${pi.name}" đã hết hạn.` };
      cost_parts.push({ kind: p.kind, price_item_id: pi.id, name: pi.name, unit: pi.unit, coef: p.coef, unit_price: Number(pi.unit_price), source: pi.source });
    }
    unit_price = Math.round(cost_parts.reduce((s, p) => s + p.coef * p.unit_price, 0) * 100) / 100;
  } else if (d.price_item_id) {
    const today = todayVN();
    const { data: pi } = await supabase.from("price_items").select("unit_price, valid_to").eq("id", d.price_item_id).maybeSingle();
    if (!pi) return { error: "Không tìm thấy đơn giá." };
    if (pi.valid_to && pi.valid_to < today) return { error: "Đơn giá đã hết hạn, hãy chọn đơn giá còn hiệu lực." };
    unit_price = Number(pi.unit_price); // chụp lại giá tại thời điểm chọn
  }
  const { error } = await supabase.from("boq_lines").update({
    quantity: d.quantity, params, quantity_source: d.quantity_source || null, drawing_ref: d.drawing_ref || null,
    price_item_id: d.price_item_id || null, unit_price, note: d.note || null,
    cost_parts, norm_source: cost_parts.length ? d.norm_source || null : null,
  }).eq("id", d.line_id);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${d.project_id}/du-toan`);
  return { ok: true };
}

const pct = z.coerce.number().min(0, "Tỷ lệ 0–100").max(100, "Tỷ lệ 0–100");
const quoteSchema = z.object({
  project_id: uuid, boq_id: uuid,
  overhead_pct: pct, management_pct: pct, contingency_pct: pct, profit_pct: pct, vat_pct: pct,
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Chọn ngày hết hiệu lực"),
});

export async function createQuote(_p: BState, fd: FormData): Promise<BState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "quote.edit")) return { error: "Bạn không có quyền lập báo giá." };
  const parsed = quoteSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { project_id, boq_id, ...rest } = parsed.data;
  const supabase = await createClient();
  const { data: last } = await supabase.from("quotes").select("version").eq("project_id", project_id).order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: q, error } = await supabase.from("quotes").insert({ project_id, boq_id, ...rest, version: (last?.version ?? 0) + 1, created_by: user.id }).select("id").single();
  if (error) return { error: friendlyDbError(error.message) };
  const { error: e2 } = await supabase.from("quote_sections").insert(quoteTemplate.sections.map((s, i) => ({ quote_id: q.id, title: s.title, body: s.body, sort: i })));
  if (e2) return { error: friendlyDbError(e2.message) };
  revalidatePath(`/du-an/${project_id}/du-toan`);
  return { ok: true };
}

const sectionSchema = z.object({ project_id: uuid, section_id: uuid, body: z.string().trim().max(5000) });
export async function saveSection(_p: BState, fd: FormData): Promise<BState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "quote.edit")) return { error: "Bạn không có quyền sửa báo giá." };
  const parsed = sectionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.from("quote_sections").update({ body: parsed.data.body }).eq("id", parsed.data.section_id);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath(`/du-an/${parsed.data.project_id}/du-toan`);
  return { ok: true };
}

// Gửi duyệt báo giá qua cổng phê duyệt bước 12 (theo phác thảo) hoặc 18 (bản cuối theo bản vẽ);
// khi duyệt, báo giá chuyển "approved".
export async function submitQuote(_p: BState, fd: FormData): Promise<BState> {
  const user = await getCurrentUser();
  if (!user || !can(user, "quote.edit")) return { error: "Bạn không có quyền gửi duyệt." };
  const ids = z.object({ project_id: uuid, quote_id: uuid }).safeParse(Object.fromEntries(fd));
  if (!ids.success) return { error: "Dữ liệu không hợp lệ." };
  const supabase = await createClient();
  const { data: lines } = await supabase.from("quotes").select("boqs(boq_lines(quantity, unit_price))").eq("id", ids.data.quote_id).single();
  const bl = ((lines?.boqs as unknown as { boq_lines: { quantity: number; unit_price: number | null }[] } | null)?.boq_lines ?? []);
  if (!bl.some((l) => Number(l.quantity) > 0)) return { error: "Bảng khối lượng chưa có hạng mục nào." };
  if (bl.some((l) => Number(l.quantity) > 0 && l.unit_price === null)) return { error: "Còn hạng mục chưa có đơn giá." };
  const stage = await quoteStage(supabase, ids.data.project_id);
  const { error } = await supabase.rpc("request_approval", {
    p_project: ids.data.project_id, p_step: stage.approvalStep, p_object_type: "quote", p_object_id: ids.data.quote_id, p_note: "Duyệt báo giá",
  });
  if (error) {
    const msg = friendlyDbError(error.message);
    return { error: /Chỉ gửi duyệt khi bước/.test(msg) ? `${msg}. Hãy bấm "Bắt đầu" ở bước ${stage.approvalStep} "${stage.approvalStep === 12 ? "Phê duyệt báo giá" : "Đối chiếu báo giá theo bản vẽ"}" trên trang dự án trước.` : msg };
  }
  await supabase.from("quotes").update({ status: "for_review" }).eq("id", ids.data.quote_id);
  revalidatePath(`/du-an/${ids.data.project_id}/du-toan`);
  revalidatePath(`/du-an/${ids.data.project_id}`);
  return { ok: true };
}
