"use client";
import { useActionState } from "react";
import { requestReset, type ForgotState } from "./actions";

export default function ForgotPage() {
  const [state, action, pending] = useActionState<ForgotState, FormData>(requestReset, {});
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <h1 className="mb-4 text-xl font-semibold">Quên mật khẩu</h1>
      {state.sent ? (
        <p className="text-sm">Nếu email có tài khoản, bạn sẽ nhận được link đặt lại mật khẩu trong vài phút.</p>
      ) : (
        <form action={action} className="space-y-3">
          <label className="block"><span className="text-sm">Email</span><input name="email" type="email" required className="input mt-1" /></label>
          {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
          <button className="btn-primary w-full" disabled={pending}>Gửi link đặt lại</button>
        </form>
      )}
      <a href="/login" className="mt-4 text-center text-sm underline">Quay lại đăng nhập</a>
    </main>
  );
}
