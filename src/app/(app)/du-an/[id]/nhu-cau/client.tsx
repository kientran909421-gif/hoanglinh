"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { sendToCustomerAgent, confirmFact, type AgentState } from "./actions";
import { DictateButton } from "@/components/dictate-button";

export function AgentInput({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<AgentState, FormData>(sendToCustomerAgent, {});
  const ref = useRef<HTMLFormElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="space-y-2">
      <input type="hidden" name="project_id" value={projectId} />
      <textarea ref={ta} name="text" rows={4} required className="input" placeholder="Chép lời khách hoặc ghi chú buổi gặp, ví dụ: Khách muốn nhà 3 tầng, 4 phòng ngủ, có phòng thờ trên tầng 3…" />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "AI đang xử lý…" : "Gửi cho AI"}</button>
        <DictateButton onText={(t) => { if (ta.current) ta.current.value = (ta.current.value ? ta.current.value + " " : "") + t; }} />
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      </div>
    </form>
  );
}

export function ConfirmFact({ projectId, factId, value }: { projectId: string; factId: string; value: string }) {
  const [state, action, pending] = useActionState<AgentState, FormData>(confirmFact, {});
  const [editing, setEditing] = useState(false);
  return (
    <form action={action} className="mt-1 flex flex-wrap items-center gap-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="fact_id" value={factId} />
      {editing ? <input name="value" defaultValue={value} className="input max-w-xs py-1 text-sm" /> : <input type="hidden" name="value" value={value} />}
      <button className="btn-primary px-2 py-1 text-xs" disabled={pending}>{editing ? "Lưu" : "Đúng, khách đã nói"}</button>
      {!editing && <button type="button" onClick={() => setEditing(true)} className="btn-secondary px-2 py-1 text-xs">Sửa</button>}
      {state.error && <span role="alert" className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}
