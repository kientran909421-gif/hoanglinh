import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { SurveyItem, SurveyFact, SurveyPhoto } from "@/lib/survey";
import { SurveyForm } from "./survey-form";
import { AiCheckButton } from "./ai-check";
import { SiteMap, type Marker } from "./site-map";

export const metadata = { title: "Phiếu khảo sát" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SurveyPage(props: PageProps<"/du-an/[id]/khao-sat/[sid]">) {
  const { id, sid } = await props.params;
  if (!UUID.test(id) || !UUID.test(sid)) notFound();
  const user = await requireUser();
  const supabase = await createClient();
  const { data: survey } = await supabase.from("surveys")
    .select("id, project_id, template_id, status, survey_date, projects(code, name)").eq("id", sid).eq("project_id", id).maybeSingle();
  if (!survey) notFound();

  const [items, facts, docs, issues, markers] = await Promise.all([
    supabase.from("checklist_items").select("code, group_code, group_name, label, help, data_type, unit, options, required, requires_photo, condition, sort").eq("template_id", survey.template_id).order("sort"),
    supabase.from("current_facts").select("id, item_code, value, unit, source, verify, note, created_at").eq("survey_id", sid),
    supabase.from("documents").select("id, item_code, title, document_versions(storage_path, version)").eq("survey_id", sid).eq("kind", "photo"),
    supabase.from("open_issues").select("id, item_code, question, raised_by_ai, created_at").eq("project_id", id).eq("status", "open").order("created_at", { ascending: false }),
    supabase.from("site_markers").select("id, x, y, label, note").eq("survey_id", sid).order("created_at"),
  ]);
  for (const r of [items, facts, docs, issues, markers]) if (r.error) throw new Error(r.error.message);

  const photos: SurveyPhoto[] = (docs.data ?? []).map((d) => {
    const v = (d.document_versions as { storage_path: string; version: number }[]).sort((a, b) => b.version - a.version)[0];
    return { id: d.id, item_code: d.item_code, title: d.title, storage_path: v?.storage_path ?? "" };
  }).filter((p) => p.storage_path);
  const signed = photos.length
    ? (await supabase.storage.from("project-files").createSignedUrls(photos.map((p) => p.storage_path), 3600)).data ?? []
    : [];
  const urls: Record<string, string> = {};
  signed.forEach((s, i) => { if (s.signedUrl) urls[photos[i].id] = s.signedUrl; });

  const proj = survey.projects as unknown as { code: string; name: string };
  const editable = can(user, "survey.edit") && survey.status === "draft";
  return (
    <div className="space-y-4">
      <Link href={`/du-an/${id}/khao-sat`} className="text-sm text-stone-500">← {proj.code} {proj.name}</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Phiếu khảo sát ngày {new Date(survey.survey_date).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</h1>
        <a href={`/du-an/${id}/khao-sat/${sid}/pdf`} target="_blank" className="btn-secondary text-sm">Xuất PDF</a>
      </div>
      <p className="text-sm text-stone-600">Mỗi mục ghi rõ nguồn: đo thực tế, khách cung cấp hay theo tài liệu. Sửa giá trị sẽ tạo bản mới, bản cũ vẫn lưu trong lịch sử.</p>
      <SurveyForm
        projectId={id} surveyId={sid} userId={user.id} editable={editable}
        items={(items.data ?? []) as SurveyItem[]} facts={(facts.data ?? []) as SurveyFact[]}
        photos={photos} photoUrls={urls}
      />
      <SiteMap surveyId={sid} userId={user.id} editable={editable}
        background={(() => { const ph = photos.find((x) => x.item_code === "A.so_do_dat"); return ph ? urls[ph.id] ?? null : null; })()}
        initial={((markers.data ?? []) as Marker[]).map((m) => ({ ...m, x: Number(m.x), y: Number(m.y) }))} />
      <section className="card space-y-2">
        <h2 className="font-semibold">AI kiểm tra mâu thuẫn và rủi ro</h2>
        <p className="text-sm text-stone-600">AI đọc số liệu đã nhập, chỉ nêu câu hỏi cần kiểm tra lại, không tự sửa hay điền số liệu.</p>
        {editable && <AiCheckButton projectId={id} surveyId={sid} />}
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {(issues.data ?? []).map((q) => <li key={q.id}>{q.item_code && <span className="font-mono text-xs text-stone-500">{q.item_code} </span>}{q.question}{q.raised_by_ai && <span className="text-xs text-stone-500"> (AI)</span>}</li>)}
        </ul>
      </section>
    </div>
  );
}
