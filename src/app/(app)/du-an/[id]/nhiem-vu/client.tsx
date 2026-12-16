"use client";
import { useActionState } from "react";
import { generateBrief, saveBrief, type BrState } from "./actions";

export function GenerateBrief({ projectId, hasBrief }: { projectId: string; hasBrief: boolean }) {
  const [s, a, p] = useActionState<BrState, FormData>(generateBrief, {});
  return (
    <form action={a} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="project_id" value={projectId} />
      <button className={hasBrief ? "btn-secondary" : "btn-primary"} disabled={p}>{p ? "AI đang soạn (1–2 phút)…" : hasBrief ? "AI soạn lại từ dữ liệu mới" : "AI soạn bản nháp"}</button>
      {s.error && <span role="alert" className="text-sm text-red-700">{s.error}</span>}
    </form>
  );
}

export function BriefEditor({ projectId, text, editable }: { projectId: string; text: string; editable: boolean }) {
  const [s, a, p] = useActionState<BrState, FormData>(saveBrief, {});
  if (!editable) return <pre className="whitespace-pre-wrap font-sans text-sm">{text}</pre>;
  return (
    <form action={a} className="space-y-2">
      <input type="hidden" name="project_id" value={projectId} />
      <textarea name="text" defaultValue={text} rows={28} className="input font-mono text-sm" />
      <div className="flex items-center gap-2">
        <button className="btn-primary" disabled={p}>{p ? "Đang lưu…" : "Lưu thành phiên bản mới"}</button>
        {s.error && <span role="alert" className="text-sm text-red-700">{s.error}</span>}
        {s.ok && <span className="text-sm text-green-800">Đã lưu.</span>}
      </div>
    </form>
  );
}
