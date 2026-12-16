import Link from "next/link";
import { Suspense } from "react";
import { requireUser, can } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { SyncStatus } from "@/components/sync-status";
import { SwRegister } from "@/components/sw-register";

// Chỉ hiện mục menu của màn hình đã hoạt động và người dùng có quyền.
const NAV: { href: string; label: string; perm?: string }[] = [
  { href: "/", label: "Tổng quan" },
  { href: "/du-an", label: "Dự án" },
  { href: "/khach-hang", label: "Khách hàng", perm: "customer.view" },
  { href: "/don-gia", label: "Đơn giá", perm: "price.view" },
  { href: "/cai-dat", label: "Cài đặt", perm: "template.edit" },
];

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-stone-500">Đang tải…</div>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const items = NAV.filter((n) => !n.perm || can(user, n.perm));
  return (
    <div className="flex min-h-screen flex-col">
      <SwRegister />
      <SyncStatus />
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <Link href="/" className="font-semibold">Hoàng Linh</Link>
          <nav className="flex flex-1 gap-4 overflow-x-auto text-sm">
            {items.map((n) => (
              <Link key={n.href} href={n.href} className="whitespace-nowrap text-stone-700 hover:text-stone-950">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="hidden text-right text-xs sm:block">
            <div className="font-medium">{user.fullName}</div>
            <div className="text-stone-500">{user.roleName}</div>
          </div>
          <form action={signOut}>
            <button className="text-sm text-stone-600 hover:text-stone-950">Đăng xuất</button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
