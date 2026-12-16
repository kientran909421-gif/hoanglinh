"use client";
import { useActionState, useEffect, useRef } from "react";
import { createPrice, type PState } from "./actions";
import { PRICE_CATEGORIES } from "@/lib/labels";

export function PriceForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState<PState, FormData>(createPrice, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3">
      <label className="block"><span className="text-sm">Nhóm *</span>
        <select name="category" className="input mt-1">{Object.entries(PRICE_CATEGORIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="block sm:col-span-2"><span className="text-sm">Tên *</span><input name="name" required className="input mt-1" placeholder="Thép CB300 D10" /></label>
      <label className="block"><span className="text-sm">Quy cách</span><input name="spec" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Thương hiệu</span><input name="brand" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Nhà cung cấp</span><input name="supplier" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Đơn vị *</span><input name="unit" required className="input mt-1" placeholder="kg, m3, công…" /></label>
      <label className="block"><span className="text-sm">Đơn giá (đồng, chưa VAT) *</span><input name="unit_price" required inputMode="decimal" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Khu vực *</span><input name="region" required defaultValue="Bắc Ninh" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Áp dụng từ *</span><input name="valid_from" type="date" required defaultValue={today} className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Hết hạn</span><input name="valid_to" type="date" className="input mt-1" /></label>
      <label className="block sm:col-span-3"><span className="text-sm">Nguồn giá * (bắt buộc)</span><input name="source" required className="input mt-1" placeholder="Báo giá NCC X số 12/2026 ngày 10/12/2026; hoặc Công bố giá VLXD Sở XD Bắc Ninh tháng 11/2026" /></label>
      <label className="block sm:col-span-3"><span className="text-sm">Ghi chú</span><input name="note" className="input mt-1" /></label>
      <div className="flex items-center gap-3 sm:col-span-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Đang lưu…" : "Thêm đơn giá"}</button>
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state.ok && <p className="text-sm text-green-800">Đã thêm.</p>}
      </div>
    </form>
  );
}
