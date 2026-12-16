"use client";
import { useActionState } from "react";
import { createProject, type ActionState } from "../actions";
import { BUILDING_TYPES } from "@/lib/labels";

type Customer = { id: string; full_name: string; phone: string | null };

export function ProjectForm({ customers, preselect }: { customers: Customer[]; preselect: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createProject, {});
  return (
    <form action={action} className="grid gap-3">
      <label className="block"><span className="text-sm">Khách hàng *</span>
        <select name="customer_id" required defaultValue={preselect} className="input mt-1">
          <option value="" disabled>— Chọn khách hàng —</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
        </select>
      </label>
      <label className="block"><span className="text-sm">Tên dự án *</span><input name="name" required placeholder="Nhà phố 3 tầng anh Nam" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Địa chỉ công trình *</span><input name="site_address" required placeholder="Thôn…, xã…, TP Bắc Ninh" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Loại công trình</span>
        <select name="building_type" defaultValue="nha_pho" className="input mt-1">
          {Object.entries(BUILDING_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Đang tạo…" : "Tạo dự án"}</button>
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      </div>
    </form>
  );
}
