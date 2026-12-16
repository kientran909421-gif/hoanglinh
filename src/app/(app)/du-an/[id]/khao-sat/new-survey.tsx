"use client";
import { useActionState } from "react";
import { createSurvey, type SState } from "./actions";

export function NewSurveyButton({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<SState, FormData>(createSurvey, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="project_id" value={projectId} />
      <button className="btn-primary" disabled={pending}>{pending ? "Đang tạo…" : "+ Phiếu khảo sát"}</button>
      {state.error && <span role="alert" className="text-sm text-red-700">{state.error}</span>}
    </form>
  );
}
