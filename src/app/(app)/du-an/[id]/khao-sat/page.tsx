import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NewSurveyButton } from "./new-survey";

export const metadata = { title: "Khảo sát hiện trạng" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS: Record<string, string> = { draft: "Đang khảo sát", for_review: "Chờ kiểm tra", approved: "Đã duyệt", issued: "Đã phát hành", superseded: "Thay thế" };

export default async function SurveysPage(props: PageProps<"/du-an/[id]/khao-sat">) {
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("id, code, name").eq("id", id).maybeSingle();
  if (!project) notFound();
  const { data: surveys, error } = await supabase.from("surveys")
    .select("id, survey_date, status, created_at, profiles(full_name)").eq("project_id", id).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (
    <div className="space-y-4">
      <Link href={`/du-an/${id}`} className="text-sm text-stone-500">← {project.code} {project.name}</Link>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Khảo sát hiện trạng</h1>
        {can(user, "survey.edit") && <NewSurveyButton projectId={id} />}
      </div>
      <ul className="card divide-y divide-stone-100 p-0">
        {(surveys ?? []).length === 0 && <li className="p-4 text-sm text-stone-500">Chưa có phiếu khảo sát.</li>}
        {(surveys ?? []).map((s) => (
          <li key={s.id}>
            <Link href={`/du-an/${id}/khao-sat/${s.id}`} className="flex justify-between p-4">
              <span>Phiếu ngày {new Date(s.survey_date).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {(s.profiles as unknown as { full_name: string } | null)?.full_name ?? "—"}</span>
              <span className="text-sm text-stone-500">{STATUS[s.status] ?? s.status}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
