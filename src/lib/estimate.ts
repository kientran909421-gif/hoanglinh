import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import workItems from "@/data/defaults/work-items.json";
import type { Line } from "@/app/(app)/du-an/[id]/du-toan/client";

export const GROUP_NAMES: Record<number, string> = Object.fromEntries(workItems.groups.map((g) => [g.no, g.name]));

// Tải bảng khối lượng mới nhất và báo giá mới nhất của dự án.
export async function loadEstimate(supabase: SupabaseClient, projectId: string) {
  const { data: boq, error } = await supabase.from("boqs").select("id, version, status").eq("project_id", projectId)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!boq) return { boq: null, lines: [] as Line[], quote: null, sections: [] };
  const [lines, quote] = await Promise.all([
    supabase.from("boq_lines").select("id, code, name, group_no, unit, formula, params, quantity, quantity_source, drawing_ref, price_item_id, unit_price, amount, note, sort, work_items(params)").eq("boq_id", boq.id).order("sort"),
    supabase.from("quotes").select("id, version, status, overhead_pct, management_pct, contingency_pct, profit_pct, vat_pct, valid_until, created_at").eq("boq_id", boq.id).order("version", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (lines.error) throw new Error(lines.error.message);
  if (quote.error) throw new Error(quote.error.message);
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
  };
}
