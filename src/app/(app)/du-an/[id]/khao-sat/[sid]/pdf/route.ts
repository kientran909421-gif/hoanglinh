import { NextResponse, type NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { surveyGaps, type SurveyItem, type SurveyFact, type SurveyPhoto } from "@/lib/survey";
import { SurveyPdf } from "@/lib/pdf/survey-pdf";
import { BUILDING_TYPES } from "@/lib/labels";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTOS = 24;

export async function GET(_req: NextRequest, ctx: RouteContext<"/du-an/[id]/khao-sat/[sid]/pdf">) {
  const { id, sid } = await ctx.params;
  if (!UUID.test(id) || !UUID.test(sid)) return NextResponse.json({ error: "Không hợp lệ" }, { status: 400 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const supabase = await createClient();
  const { data: survey } = await supabase.from("surveys")
    .select("id, template_id, survey_date, status, profiles(full_name), projects(code, name, site_address, building_type, customers(full_name))")
    .eq("id", sid).eq("project_id", id).maybeSingle();
  if (!survey) return NextResponse.json({ error: "Không tìm thấy phiếu hoặc không có quyền" }, { status: 404 });

  const [items, facts, docs, markers, issues] = await Promise.all([
    supabase.from("checklist_items").select("code, group_code, group_name, label, help, data_type, unit, options, required, requires_photo, condition, sort").eq("template_id", survey.template_id).order("sort"),
    supabase.from("current_facts").select("id, item_code, value, unit, source, verify, note, created_at").eq("survey_id", sid),
    supabase.from("documents").select("id, item_code, title, document_versions(storage_path, version, mime)").eq("survey_id", sid).eq("kind", "photo").order("created_at"),
    supabase.from("site_markers").select("x, y, label, note").eq("survey_id", sid).order("created_at"),
    supabase.from("open_issues").select("question, raised_by_ai").eq("project_id", id).eq("status", "open").order("created_at"),
  ]);
  for (const r of [items, facts, docs, markers, issues]) if (r.error) return NextResponse.json({ error: r.error.message }, { status: 500 });

  const photoRows = (docs.data ?? []).map((d) => {
    const v = (d.document_versions as { storage_path: string; version: number; mime: string | null }[]).sort((a, b) => b.version - a.version)[0];
    return { id: d.id, item_code: d.item_code, title: d.title, storage_path: v?.storage_path ?? "", mime: v?.mime ?? "" };
  }).filter((p) => p.storage_path);
  async function load(path: string, mime: string) {
    if (!/jpe?g|png/i.test(mime)) return null; // định dạng PDF không nhúng được (HEIC…) thì bỏ qua
    const { data, error } = await supabase.storage.from("project-files").download(path);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }
  const photos = await Promise.all(photoRows.slice(0, MAX_PHOTOS).map(async (p) => ({ item_code: p.item_code, title: p.title, data: await load(p.storage_path, p.mime) })));
  const sketchRow = photoRows.find((p) => p.item_code === "A.so_do_dat");
  const sketch = sketchRow ? await load(sketchRow.storage_path, sketchRow.mime) : null;

  const proj = survey.projects as unknown as { code: string; name: string; site_address: string | null; building_type: string; customers: { full_name: string } | null };
  const its = (items.data ?? []) as SurveyItem[];
  const fs = (facts.data ?? []) as SurveyFact[];
  const pdf = await renderToBuffer(SurveyPdf({
    project: { code: proj.code, name: proj.name, site_address: proj.site_address, building_type: BUILDING_TYPES[proj.building_type] ?? proj.building_type, customer: proj.customers?.full_name ?? "—" },
    survey: { survey_date: survey.survey_date, status: survey.status, surveyor: (survey.profiles as unknown as { full_name: string } | null)?.full_name ?? "—" },
    items: its, facts: fs, gaps: surveyGaps(its, fs, photoRows as SurveyPhoto[]),
    photos, sketch, markers: (markers.data ?? []).map((m) => ({ ...m, x: Number(m.x), y: Number(m.y) })),
    issues: issues.data ?? [], generatedBy: user.fullName,
  }));
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="khao-sat-${proj.code}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
