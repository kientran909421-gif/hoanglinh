import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { aiConfigured } from "@/lib/ai/client";
import { GenerateBrief, BriefEditor } from "./client";

export const metadata = { title: "Nhiệm vụ thiết kế" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function BriefPage(props: PageProps<"/du-an/[id]/nhiem-vu">) {
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("id, code, name").eq("id", id).maybeSingle();
  if (!project) notFound();
  const { data: briefs, error } = await supabase.from("design_briefs")
    .select("id, version, status, content, created_at, profiles(full_name)").eq("project_id", id).order("version", { ascending: false });
  if (error) throw new Error(error.message);
  const cur = briefs?.[0];
  const content = cur?.content as { text?: string; generated_by?: string } | undefined;
  const editable = can(user, "brief.edit");
  return (
    <div className="space-y-4">
      <Link href={`/du-an/${id}`} className="text-sm text-stone-500">← {project.code} {project.name}</Link>
      <h1 className="text-2xl font-semibold">Nhiệm vụ thiết kế (Design Brief)</h1>
      <p className="text-sm text-stone-600">AI chỉ dùng dữ liệu nhu cầu đã được nhân viên xác nhận và số liệu khảo sát; các chỗ thiếu được đánh dấu [CẦN XÁC NHẬN]. KTS đọc, sửa và lưu thành phiên bản mới.</p>
      {editable && aiConfigured() && <GenerateBrief projectId={id} hasBrief={Boolean(cur)} />}
      {!aiConfigured() && <p className="card text-amber-900">Máy chủ chưa có khóa Claude API, KTS vẫn có thể tự soạn bên dưới.</p>}
      <section className="card space-y-2">
        {cur ? (
          <p className="text-xs text-stone-500">Phiên bản {cur.version} · {content?.generated_by === "ai" ? "AI soạn nháp" : "KTS chỉnh sửa"} · {(cur.profiles as unknown as { full_name: string } | null)?.full_name ?? ""} · {new Date(cur.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>
        ) : <p className="text-sm text-stone-500">Chưa có nhiệm vụ thiết kế.</p>}
        {(cur || editable) && <BriefEditor key={cur?.id ?? "new"} projectId={id} text={content?.text ?? ""} editable={editable} />}
      </section>
      {(briefs ?? []).length > 1 && (
        <details className="card text-sm"><summary>Các phiên bản trước ({(briefs ?? []).length - 1})</summary>
          <ul className="mt-2 space-y-1">{(briefs ?? []).slice(1).map((b) => <li key={b.id}>v{b.version} · {new Date(b.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {(b.content as { generated_by?: string }).generated_by === "ai" ? "AI" : "KTS"}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
