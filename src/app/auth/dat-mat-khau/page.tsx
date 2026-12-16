import { SetPasswordForm } from "./form";

export const metadata = { title: "Đặt mật khẩu" };

export default function SetPasswordPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <h1 className="mb-1 text-xl font-semibold">Đặt mật khẩu</h1>
      <p className="mb-4 text-sm text-stone-600">Tối thiểu 10 ký tự. Chỉ bạn biết mật khẩu này.</p>
      <SetPasswordForm />
    </main>
  );
}
