"use client";
import { useActionState } from "react";
import { aiCheckSurvey, type SState } from "../actions";

export function AiCheckButton({ projectId, surveyId }: { projectId: string; surveyId: string }) {
  const [state, action, pending] = useActionState<SState, FormData>(aiCheckSurvey, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="survey_id" value={surveyId} />
      <button className="btn-secondary" disabled={pending}>{pending ? "AI đang kiểm tra…" : "Cho AI kiểm tra phiếu"}</button>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state.message && <p className="whitespace-pre-wrap text-sm">{state.message}</p>}
    </form>
  );
}
