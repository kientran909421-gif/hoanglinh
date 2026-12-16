// Logic phiếu khảo sát dùng chung cho máy chủ và trình duyệt (không phụ thuộc Supabase).
export type SurveyItem = {
  code: string; group_code: string; group_name: string; label: string; help: string | null;
  data_type: "text" | "number" | "choice" | "multi" | "bool" | "date" | "photo";
  unit: string | null; options: string[] | null; required: boolean; requires_photo: boolean;
  condition: { code: string; equals?: string; not_equals?: string } | null; sort: number;
};
export type SurveyFact = { id: string; item_code: string; value: unknown; unit: string | null; source: string; verify: string; note: string | null; created_at: string };
export type SurveyPhoto = { id: string; item_code: string | null; title: string; storage_path: string };

export const SOURCE_LABEL: Record<string, string> = {
  do_thuc_te: "Đo/quan sát thực tế",
  khach_cung_cap: "Khách cung cấp",
  tai_lieu: "Theo tài liệu",
  ai_de_xuat: "AI đề xuất",
};

export function valueText(v: unknown) {
  if (v === null || v === undefined) return "";
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : JSON.stringify(v);
}

export function isVisible(item: SurveyItem, values: Map<string, string>) {
  const c = item.condition;
  if (!c) return true;
  const v = values.get(c.code);
  if (c.equals !== undefined) return v === c.equals;
  if (c.not_equals !== undefined) return v !== undefined && v !== c.not_equals;
  return true;
}

export type Gap = { code: string; label: string; group: string; kind: "value" | "photo" };

// Kiểm tra thiếu dữ liệu theo quy tắc cố định (không dùng AI).
export function surveyGaps(items: SurveyItem[], facts: SurveyFact[], photos: SurveyPhoto[]): Gap[] {
  const values = new Map<string, string>();
  for (const f of facts) values.set(f.item_code, valueText(f.value));
  const photoCodes = new Set(photos.map((p) => p.item_code).filter(Boolean) as string[]);
  const gaps: Gap[] = [];
  for (const it of items) {
    if (!isVisible(it, values)) continue;
    const hasValue = it.data_type === "photo" ? photoCodes.has(it.code) : Boolean(values.get(it.code));
    if (it.required && !hasValue) gaps.push({ code: it.code, label: it.label, group: it.group_name, kind: it.data_type === "photo" ? "photo" : "value" });
    else if (it.requires_photo && hasValue && !photoCodes.has(it.code)) gaps.push({ code: it.code, label: it.label, group: it.group_name, kind: "photo" });
  }
  return gaps;
}
