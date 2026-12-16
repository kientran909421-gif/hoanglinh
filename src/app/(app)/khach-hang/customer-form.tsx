"use client";
import { useActionState, useEffect, useRef } from "react";
import { createCustomer, type FormState } from "./actions";

export function CustomerForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createCustomer, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2">
      <label className="block"><span className="text-sm">Họ tên *</span><input name="full_name" required className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Điện thoại</span><input name="phone" inputMode="tel" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Email</span><input name="email" type="email" className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Nguồn khách</span><input name="lead_source" placeholder="Giới thiệu, Facebook…" className="input mt-1" /></label>
      <label className="block sm:col-span-2"><span className="text-sm">Địa chỉ liên hệ</span><input name="address" className="input mt-1" /></label>
      <label className="block sm:col-span-2"><span className="text-sm">Ghi chú</span><textarea name="note" rows={2} className="input mt-1" /></label>
      <div className="sm:col-span-2 flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Đang lưu…" : "Thêm khách hàng"}</button>
        {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state.ok && <p className="text-sm text-green-800">Đã thêm.</p>}
      </div>
    </form>
  );
}
