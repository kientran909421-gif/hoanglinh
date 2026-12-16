import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadCustomerContext, factStatus } from "@/lib/ai/customer-agent";
import { aiConfigured } from "@/lib/ai/client";
import { AgentInput, ConfirmFact } from "./client";

export const metadata = { title: "Phỏng vấn nhu cầu" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_MARK = "\n\n[Trạng thái hồ sơ";

type Block = { type: string; text?: string };
const fmt = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

export default async function RequirementPage(props: PageProps<"/du-an/[id]/nhu-cau">) {
  const { id } = await props.params;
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

  const chat = (hist.data ?? []).flatMap((m) => {
    const texts = (m.content as Block[]).filter((b) => b.type === "text" && b.text).map((b) => b.text!);
    if (!texts.length) return [];
    const text = texts.join("\n").split(STATE_MARK)[0];
    return [{ id: m.id, role: m.role, text }];
  });
  const status = ctx ? factStatus(ctx.items, ctx.facts) : [];
  const required = status.filter((s) => s.item.required);
  const doneReq = required.filter((s) => s.state === "confirmed").length;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/du-an/${id}`} className="text-sm text-stone-500">← {project.code} {project.name}</Link>
        <h1 className="text-2xl font-semibold">Phỏng vấn nhu cầu khách hàng</h1>
        <p className="text-sm text-stone-600">AI chỉ ĐỀ XUẤT; nhân viên xác nhận từng mục với khách. Mục bắt buộc đã xác nhận: <b>{doneReq}/{required.length}</b></p>
      </div>
      {!ctx && <p className="card text-amber-900">Chưa có checklist nhu cầu. Chủ doanh nghiệp vào <Link href="/cai-dat" className="underline">Cài đặt</Link> → Nạp mẫu mặc định.</p>}
      {!aiConfigured() && <p className="card text-amber-900">Máy chủ chưa có khóa Claude API nên AI chưa chạy được. Vẫn xem và xác nhận dữ liệu bình thường.</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <section className="card space-y-3">
          <h2 className="font-semibold">Hội thoại với AI</h2>
          {chat.length === 0 && <p className="text-sm text-stone-500">Chưa có nội dung. Dán ghi chú cuộc gặp khách để bắt đầu.</p>}
          <ul className="space-y-3">
            {chat.map((m) => (
              <li key={m.id} className={m.role === "user" ? "ml-8 rounded-lg bg-stone-100 p-3 text-sm" : "mr-8 rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm"}>
                <div className="mb-1 text-xs text-stone-500">{m.role === "user" ? "Nhân viên" : "AI"}</div>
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
    </div>
  );
}
