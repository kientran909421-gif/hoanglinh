import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import workItems from "@/data/defaults/work-items.json";
import type { Line } from "@/app/(app)/du-an/[id]/du-toan/client";

export const GROUP_NAMES: Record<number, string> = Object.fromEntries(workItems.groups.map((g) => [g.no, g.name]));

// Báo giá đang ở giai đoạn nào của quy trình 18 bước:
// trước khi hồ sơ kỹ thuật được duyệt (bước 17) thì khối lượng là theo phác thảo.
export async function quoteStage(supabase: SupabaseClient, projectId: string) {
  const { data } = await supabase.from("project_steps").select("step_no, status").eq("project_id", projectId).in("step_no", [12, 13, 17, 18]);
  const st = Object.fromEntries((data ?? []).map((r) => [r.step_no, r.status as string]));
  const sketchBased = st[17] !== "completed";
  // Gửi duyệt ở bước 12 (báo giá theo phác thảo) hoặc bước 18 (báo giá cuối theo bản vẽ)
  const approvalStep = st[12] === "completed" ? 18 : 12;
  return { sketchBased, approvalStep, customerAccepted: st[13] === "completed" };
}

export const SKETCH_NOTE =
  "Khối lượng bóc theo bản phác thảo phương án, chưa phải hồ sơ thiết kế kỹ thuật. Sau khi khách chốt giá và hoàn thiện bản vẽ, khối lượng sẽ được đối chiếu lại; mọi chênh lệch thể hiện ở phiên bản báo giá sau.";

// Tải bảng khối lượng mới nhất và báo giá mới nhất của dự án.
export async function loadEstimate(supabase: SupabaseClient, projectId: string) {
  const { data: boq, error } = await supabase.from("boqs").select("id, version, status").eq("project_id", projectId)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!boq) return { boq: null, lines: [] as Line[], quote: null, sections: [], prev: null };
  const [lines, quote] = await Promise.all([
    supabase.from("boq_lines").select("id, code, name, group_no, unit, formula, params, quantity, quantity_source, drawing_ref, price_item_id, unit_price, amount, cost_parts, norm_source, note, sort, work_items(params)").eq("boq_id", boq.id).order("sort"),
    supabase.from("quotes").select("id, version, status, overhead_pct, management_pct, contingency_pct, profit_pct, vat_pct, valid_until, created_at").eq("boq_id", boq.id).order("version", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (lines.error) throw new Error(lines.error.message);
  if (quote.error) throw new Error(quote.error.message);
  // Bảng khối lượng phiên bản trước (để đối chiếu phác thảo ↔ bản vẽ)
  let prev: { version: number; lines: { code: string; name: string; quantity: number; unit_price: number | null; amount: number }[] } | null = null;
  if (boq.version > 1) {
    const { data: pb } = await supabase.from("boqs").select("id, version").eq("project_id", projectId).eq("version", boq.version - 1).maybeSingle();
    if (pb) {
      const { data: pl } = await supabase.from("boq_lines").select("code, name, quantity, unit_price, amount").eq("boq_id", pb.id);
      prev = { version: pb.version, lines: (pl ?? []).map((l) => ({ ...l, quantity: Number(l.quantity), unit_price: l.unit_price === null ? null : Number(l.unit_price), amount: Number(l.amount) })) };
    }
  }
  const sections = quote.data
    ? (await supabase.from("quote_sections").select("id, title, body, sort").eq("quote_id", quote.data.id).order("sort")).data ?? []
    : [];
  return {
    boq,
    lines: (lines.data ?? []).map((l) => ({
      ...l, quantity: Number(l.quantity), unit_price: l.unit_price === null ? null : Number(l.unit_price), amount: Number(l.amount),
      defParams: ((l.work_items as unknown as { params: Line["defParams"] } | null)?.params) ?? [],
    })) as Line[],
    quote: quote.data ? { ...quote.data, overhead_pct: Number(quote.data.overhead_pct), management_pct: Number(quote.data.management_pct), contingency_pct: Number(quote.data.contingency_pct), profit_pct: Number(quote.data.profit_pct), vat_pct: Number(quote.data.vat_pct) } : null,
    sections: sections as { id: string; title: string; body: string | null; sort: number }[],
    prev,
  };
}
