"use client";
import { useActionState, useState } from "react";
import { updateProject, deleteProject, type ActionState } from "../actions";
import { BUILDING_TYPES } from "@/lib/labels";

type Customer = { id: string; full_name: string; phone: string | null };
type Project = { id: string; code: string; name: string; site_address: string | null; building_type: string; customer_id: string };

export function ProjectAdmin({ initialMode = "", project, customers, canEdit, canDelete }: { initialMode?: "" | "edit" | "delete"; project: Project; customers: Customer[]; canEdit: boolean; canDelete: boolean }) {
  const [mode, setMode] = useState<"" | "edit" | "delete">(initialMode);
  const [editState, editAction, editing] = useActionState<ActionState, FormData>(updateProject, {});
  const [delState, delAction, deleting] = useActionState<ActionState, FormData>(deleteProject, {});
  const [confirm, setConfirm] = useState("");
  const [seen, setSeen] = useState(editState);
  if (seen !== editState) { setSeen(editState); if (editState.ok) setMode(""); }
  if (!canEdit && !canDelete) return null;
  return (
    <div className="mt-2">
      <div className="flex gap-2 text-sm">
        {canEdit && <button type="button" onClick={() => setMode(mode === "edit" ? "" : "edit")} className="rounded px-2 py-1 text-blue-700 hover:bg-blue-50">{mode === "edit" ? "Đóng" : "Sửa thông tin dự án"}</button>}
        {canDelete && <button type="button" onClick={() => setMode(mode === "delete" ? "" : "delete")} className="rounded px-2 py-1 text-red-700 hover:bg-red-50">{mode === "delete" ? "Huỷ" : "Xoá dự án"}</button>}
        {editState.ok && mode === "" && <span className="py-1 text-green-800">Đã lưu thông tin dự án.</span>}
      </div>

      {mode === "edit" && (
        <form action={editAction} className="card mt-2 grid max-w-2xl gap-3">
          <input type="hidden" name="id" value={project.id} />
          <label className="block"><span className="text-sm">Khách hàng *</span>
            <select name="customer_id" required defaultValue={project.customer_id} className="input mt-1">
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
            </select></label>
          <label className="block"><span className="text-sm">Tên dự án *</span><input name="name" required defaultValue={project.name} className="input mt-1" /></label>
          <label className="block"><span className="text-sm">Địa chỉ công trình *</span><input name="site_address" required defaultValue={project.site_address ?? ""} className="input mt-1" /></label>
          <label className="block"><span className="text-sm">Loại công trình</span>
            <select name="building_type" defaultValue={project.building_type} className="input mt-1">
              {Object.entries(BUILDING_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></label>
          <p className="text-xs text-stone-500">Mã dự án {project.code} giữ nguyên. Mọi thay đổi được ghi vào nhật ký.</p>
          <div className="flex items-center gap-3">
            <button className="btn-primary" disabled={editing}>{editing ? "Đang lưu…" : "Lưu"}</button>
            {editState.error && <p role="alert" className="text-sm text-red-700">{editState.error}</p>}
          </div>
        </form>
      )}

      {mode === "delete" && (
        <form action={delAction} className="card mt-2 max-w-2xl space-y-3 border-red-200 bg-red-50/50">
          <input type="hidden" name="id" value={project.id} />
          <p className="text-sm">Xoá dự án sẽ xoá luôn toàn bộ dữ liệu của dự án: nhu cầu, khảo sát, nhiệm vụ thiết kế, bảng khối lượng, báo giá, phê duyệt. <b>Không hoàn tác được trên giao diện</b> (nhật ký hệ thống vẫn giữ bản sao để khôi phục khi thật cần). Dự án khách đã chốt giá thì không xoá được.</p>
          <label className="block text-sm">Gõ mã dự án <b className="font-mono">{project.code}</b> để xác nhận
            <input name="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="input mt-1 font-mono" /></label>
          <div className="flex items-center gap-3">
            <button className="rounded bg-red-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-40" disabled={deleting || confirm.trim() !== project.code}>{deleting ? "Đang xoá…" : "Xoá vĩnh viễn dự án"}</button>
            {delState.error && <p role="alert" className="text-sm text-red-700">{delState.error}</p>}
          </div>
        </form>
      )}
    </div>
  );
}
