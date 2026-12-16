import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import survey from "@/data/defaults/survey-checklist.json";
import requirement from "@/data/defaults/requirement-checklist.json";
import workItems from "@/data/defaults/work-items.json";

type ChecklistJson = {
  kind: string;
  name: string;
  groups: {
    code: string;
    name: string;
    items: {
      code: string; label: string; data_type: string; unit?: string; help?: string;
      required?: boolean; requires_photo?: boolean; options?: string[];
      condition?: Record<string, unknown>;
    }[];
  }[];
};

// Nạp mẫu mặc định cho doanh nghiệp. Chỉ thêm phần còn thiếu, không ghi đè chỉnh sửa của công ty.
export async function seedOrgDefaults(supabase: SupabaseClient, orgId: string) {
  const result = { checklists: 0, checklistItems: 0, workItems: 0 };

  for (const tpl of [survey, requirement] as ChecklistJson[]) {
    const { data: existing, error: e1 } = await supabase
      .from("checklist_templates").select("id").eq("org_id", orgId).eq("kind", tpl.kind).limit(1);
    if (e1) throw new Error(e1.message);
    if (existing && existing.length > 0) continue;

    const { data: created, error: e2 } = await supabase
      .from("checklist_templates")
      .insert({ org_id: orgId, kind: tpl.kind, name: tpl.name, version: 1 })
      .select("id").single();
    if (e2) throw new Error(e2.message);
    result.checklists++;

    let sort = 0;
    const rows = tpl.groups.flatMap((g) =>
      g.items.map((it) => ({
        template_id: created.id,
        group_code: g.code,
        group_name: g.name,
        code: it.code,
        label: it.label,
        help: it.help ?? null,
        data_type: it.data_type,
        unit: it.unit ?? null,
        options: it.options ?? null,
        required: it.required ?? false,
        requires_photo: it.requires_photo ?? false,
        condition: it.condition ?? null,
        sort: sort++,
      }))
    );
    const { error: e3 } = await supabase.from("checklist_items").insert(rows);
    if (e3) throw new Error(e3.message);
    result.checklistItems += rows.length;
  }

  const { data: haveWi, error: e4 } = await supabase.from("work_items").select("code").eq("org_id", orgId);
  if (e4) throw new Error(e4.message);
  const have = new Set((haveWi ?? []).map((w) => w.code));
  const toAdd = workItems.items
    .filter((w) => !have.has(w.code))
    .map((w) => ({ org_id: orgId, code: w.code, name: w.name, group_no: w.group_no, unit: w.unit, formula: w.formula, params: w.params }));
  if (toAdd.length) {
    const { error: e5 } = await supabase.from("work_items").insert(toAdd);
    if (e5) throw new Error(e5.message);
    result.workItems = toAdd.length;
  }
  return result;
}
