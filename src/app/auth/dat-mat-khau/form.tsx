"use client";
import { useActionState } from "react";
import { setPassword, type PwState } from "./actions";

export function SetPasswordForm() {
  const [state, action, pending] = useActionState<PwState, FormData>(setPassword, {});
  return (
    <form action={action} className="space-y-3">
      <label className="block"><span className="text-sm">Mật khẩu mới</span>
        <input name="password" type="password" autoComplete="new-password" required minLength={10} className="input mt-1" /></label>
      <label className="block"><span className="text-sm">Nhập lại mật khẩu</span>
        <input name="confirm" type="password" autoComplete="new-password" required minLength={10} className="input mt-1" /></label>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Đang lưu…" : "Lưu mật khẩu"}</button>
    </form>
  );
}
