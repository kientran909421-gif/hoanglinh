import { Suspense } from "react";
import { LoginForm } from "./form";
import { HashSession } from "@/app/auth/hash-session";

export const metadata = { title: "Đăng nhập" };

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <Suspense>
      <Login {...props} />
    </Suspense>
  );
}

async function Login({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const noProfile = sp.reason === "no-profile";
  const linkExpired = sp.reason === "link-expired";
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">Hoàng Linh – Quản lý dự án</h1>
        <p className="mb-6 mt-1 text-sm text-stone-600">Thiết kế, khảo sát và dự toán nhà ở</p>
        {noProfile && (
          <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            Tài khoản chưa được cấp quyền. Liên hệ chủ doanh nghiệp để được thêm vào hệ thống.
          </p>
        )}
        <HashSession />
        {linkExpired && (
          <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            Link trong email đã hết hạn hoặc đã dùng. Hãy bấm “Quên mật khẩu” để nhận link mới.
          </p>
        )}
        <LoginForm next={next} />
        <a href="/auth/quen-mat-khau" className="mt-4 block text-center text-sm text-stone-600 underline">Quên mật khẩu</a>
      </div>
    </main>
  );
}
