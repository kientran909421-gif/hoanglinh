"use client";
import { useActionState } from "react";
import { setStepStatus, requestApproval, decideApproval, type ActionState } from "../actions";
import { NEXT_ACTIONS } from "@/lib/labels";

export function StepControls({ projectId, stepNo, status, requiresApproval }: {
  projectId: string; stepNo: number; status: string; requiresApproval: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStepStatus, {});
  const [rState, rAction, rPending] = useActionState<ActionState, FormData>(requestApproval, {});
  // Bước có cổng duyệt không được tự "Hoàn thành": phải gửi duyệt.
  const actions = (NEXT_ACTIONS[status] ?? []).filter((a) => !(requiresApproval && a.to === "completed"));
  const err = state.error ?? rState.error;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.map((a) => (
        <form key={a.to} action={action}>
          <input type="hidden" name="project_id" value={projectId} />
          <input type="hidden" name="step_no" value={stepNo} />
          <input type="hidden" name="status" value={a.to} />
          <button className="btn-secondary text-xs" disabled={pending}>{a.label}</button>
        </form>
      ))}
      {requiresApproval && status === "in_progress" && (
        <form action={rAction}>
          <input type="hidden" name="project_id" value={projectId} />
          <input type="hidden" name="step_no" value={stepNo} />
          <button className="btn-primary text-xs" disabled={rPending}>Gửi duyệt</button>
        </form>
      )}
      {err && <p role="alert" className="w-full text-xs text-red-700">{err}</p>}
    </div>
  );
}

export function ApprovalDecision({ projectId, approvalId }: { projectId: string; approvalId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(decideApproval, {});
  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="approval_id" value={approvalId} />
      <textarea name="comment" rows={2} placeholder="Nhận xét (bắt buộc khi từ chối)" className="input text-sm" />
      <div className="flex gap-2">
        <button name="decision" value="approve" className="btn-primary text-xs" disabled={pending}>Duyệt</button>
        <button name="decision" value="reject" className="btn-secondary text-xs" disabled={pending}>Từ chối</button>
      </div>
      {state.error && <p role="alert" className="text-xs text-red-700">{state.error}</p>}
    </form>
  );
}
