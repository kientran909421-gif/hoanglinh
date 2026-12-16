import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadCustomerContext, factStatus } from "@/lib/ai/customer-agent";
import { aiConfigured } from "@/lib/ai/client";
import { AgentInput, ConfirmFact, ManualField, PhotoField } from "./client";

export const metadata = { title: "Phỏng vấn nhu cầu" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_MARK = "\n\n[Trạng thái hồ sơ";

type Block = { type: string; text?: string };
const IMG_MARK = /^\[(\d+) ảnh ghi chú buổi gặp khách\]\n/;
const fmt = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

export default async function RequirementPage(props: PageProps<"/du-an/[id]/nhu-cau">) {
  const { id } = await props.params;
  const mode = (await props.searchParams)["che-do"] === "ai" ? "ai" : "tay";
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("id, code, name").eq("id", id).maybeSingle();
  if (!project) notFound();
  const editable = can(user, "requirement.edit");

  const [ctx, hist, issues] = await Promise.all([
    loadCustomerContext(supabase, id, user.orgId),
    supabase.from("agent_messages").select("id, role, content, created_at").eq("project_id", id).eq("agent", "customer").order("id"),
    supabase.from("open_issues").select("id, item_code, question, status, raised_by_ai").eq("project_id", id).eq("status", "open").order("created_at"),
  ]);
  if (hist.error) throw new Error(hist.error.message);

  // Ảnh của các mục kiểu ảnh (vd. ảnh công trình tham khảo khách thích)
  const { data: pdocs } = await supabase.from("documents").select("id, item_code, title, document_versions(storage_path, version)")
    .eq("project_id", id).eq("discipline", "nhu_cau").eq("kind", "photo").order("created_at");
  const plist = (pdocs ?? []).map((d) => ({ id: d.id, item_code: d.item_code as string, title: d.title,
    path: (d.document_versions as { storage_path: string; version: number }[]).sort((a, b) => b.version - a.version)[0]?.storage_path })).filter((p) => p.path);
  const signed = plist.length ? (await supabase.storage.from("project-files").createSignedUrls(plist.map((p) => p.path!), 3600)).data ?? [] : [];
  const photosBy = new Map<string, { id: string; url: string; title: string }[]>();
  plist.forEach((p, i) => { const url = signed[i]?.signedUrl; if (url) photosBy.set(p.item_code, [...(photosBy.get(p.item_code) ?? []), { id: p.id, url, title: p.title }]); });

  const chat = (hist.data ?? []).flatMap((m) => {
    const blocks = m.content as Block[];
    const texts = blocks.filter((b) => b.type === "text" && b.text).map((b) => b.text!);
    if (!texts.length) return [];
    const nImg = blocks.filter((b) => b.type === "image").length;
    const text = texts.join("\n").split(STATE_MARK)[0].replace(IMG_MARK, "");
    return [{ id: m.id, role: m.role, text, nImg }];
  });
  const status = ctx ? factStatus(ctx.items, ctx.facts) : [];
  const required = status.filter((s) => s.item.required);
  const doneReq = required.filter((s) => s.state === "confirmed").length;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/du-an/${id}`} className="text-sm text-stone-500">← {project.code} {project.name}</Link>
        <h1 className="text-2xl font-semibold">Phỏng vấn nhu cầu khách hàng</h1>
        <p className="text-sm text-stone-600">Mục bắt buộc đã có: <b>{doneReq}/{required.length}</b></p>
        <nav className="mt-3 inline-flex rounded-lg border border-stone-200 p-0.5 text-sm">
          <Link href={`/du-an/${id}/nhu-cau`} className={`rounded-md px-3 py-1.5 ${mode === "tay" ? "bg-stone-900 text-white" : "text-stone-600"}`}>✍️ Nhập tay</Link>
          <Link href={`/du-an/${id}/nhu-cau?che-do=ai`} className={`rounded-md px-3 py-1.5 ${mode === "ai" ? "bg-stone-900 text-white" : "text-stone-600"}`}>🤖 AI tổng hợp (nói, dán, ảnh ghi chú)</Link>
        </nav>
      </div>
      {!ctx && <p className="card text-amber-900">Chưa có checklist nhu cầu. Chủ doanh nghiệp vào <Link href="/cai-dat" className="underline">Cài đặt</Link> → Nạp mẫu mặc định.</p>}
      {mode === "ai" && !aiConfigured() && <p className="card text-amber-900">Máy chủ chưa có khóa Claude API nên AI chưa chạy được. Vẫn xem và xác nhận dữ liệu bình thường.</p>}

      {mode === "tay" && ctx && (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <section className="card space-y-5">
            <p className="text-sm text-stone-600">Nhân viên ghi trực tiếp thông tin khách cung cấp. Sửa một mục sẽ tạo bản mới, bản cũ vẫn lưu trong lịch sử.</p>
            {[...new Set(status.map((s) => s.item.group_name))].map((g) => (
              <div key={g}>
                <h2 className="mb-2 font-semibold">{g}</h2>
                <ul className="space-y-3 text-sm">
                  {status.filter((s) => s.item.group_name === g).map((s) => (
                    <li key={s.item.code}>
                      <div className="flex items-start justify-between gap-2">
                        <span>{s.item.label}{s.item.required && <span className="text-red-700"> *</span>}{s.item.unit ? <span className="text-stone-500"> ({s.item.unit})</span> : null}</span>
                        {s.state === "proposed" && <span className="shrink-0 rounded bg-amber-50 px-1.5 text-xs text-amber-800">AI đề xuất: {fmt(s.proposed[0].value)}</span>}
                      </div>
                      {s.item.data_type === "photo"
                        ? (editable
                          ? <PhotoField projectId={id} userId={user.id} code={s.item.code} label={s.item.label} photos={photosBy.get(s.item.code) ?? []} />
                          : <div className="flex flex-wrap gap-2">{(photosBy.get(s.item.code) ?? []).map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.url} alt={p.title} className="h-24 w-24 rounded border object-cover" /></a>)}</div>)
                        : editable
                        ? <ManualField projectId={id} code={s.item.code} current={s.confirmed ? fmt(s.confirmed.value) : ""} options={s.item.options} />
                        : <div className="text-stone-700">{s.confirmed ? fmt(s.confirmed.value) : "—"}</div>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
          {(issues.data ?? []).length > 0 && (
            <aside><section className="card">
              <h2 className="font-semibold">Cần làm rõ với khách</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{(issues.data ?? []).map((q) => <li key={q.id}>{q.question}</li>)}</ul>
            </section></aside>
          )}
        </div>
      )}

      {mode === "ai" && (
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <section className="card space-y-3">
            <h2 className="font-semibold">Hội thoại với AI</h2>
            {chat.length === 0 && <p className="text-sm text-stone-500">Chưa có nội dung. Dán ghi chú, đọc bằng giọng nói hoặc chụp ảnh ghi chú buổi gặp khách; AI tổng hợp thành checklist để nhân viên xác nhận.</p>}
            <ul className="space-y-3">
              {chat.map((m) => (
                <li key={m.id} className={m.role === "user" ? "ml-8 rounded-lg bg-stone-100 p-3 text-sm" : "mr-8 rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm"}>
                  <div className="mb-1 text-xs text-stone-500">{m.role === "user" ? "Nhân viên" : "AI"}{m.nImg ? ` · 📷 ${m.nImg} ảnh ghi chú` : ""}</div>
                  <div className="whitespace-pre-wrap">{m.text}</div>
                </li>
              ))}
            </ul>
            {editable && ctx && <AgentInput projectId={id} />}
          </section>
  
          <aside className="space-y-4">
            {(issues.data ?? []).length > 0 && (
              <section className="card">
                <h2 className="font-semibold">Cần làm rõ với khách</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{(issues.data ?? []).map((q) => <li key={q.id}>{q.question}</li>)}</ul>
              </section>
            )}
            <section className="card">
              <h2 className="font-semibold">Checklist nhu cầu</h2>
              <ul className="mt-2 space-y-3 text-sm">
                {status.map((s) => (
                  <li key={s.item.code}>
                    <div className="flex items-start justify-between gap-2">
                      <span>{s.item.label}{s.item.required && <span className="text-red-700"> *</span>}</span>
                      <span className={`shrink-0 rounded px-1.5 text-xs ${s.state === "confirmed" ? "bg-green-50 text-green-800" : s.state === "proposed" ? "bg-amber-50 text-amber-800" : "bg-stone-100 text-stone-500"}`}>
                        {s.state === "confirmed" ? "Khách cung cấp" : s.state === "proposed" ? "AI đề xuất" : "Còn thiếu"}
                      </span>
                    </div>
                    {s.confirmed && <div className="text-stone-700">{fmt(s.confirmed.value)}{s.confirmed.unit ? ` ${s.confirmed.unit}` : ""}</div>}
                    {!s.confirmed && s.proposed.map((f) => (
                      <div key={f.id} className="mt-1 rounded border border-amber-200 bg-amber-50/50 p-2">
                        <div>{fmt(f.value)}{f.unit ? ` ${f.unit}` : ""}</div>
                        {"note" in f && f.note ? <div className="text-xs text-stone-500">{String(f.note)}</div> : null}
                        {editable && <ConfirmFact projectId={id} factId={f.id} value={fmt(f.value)} />}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
