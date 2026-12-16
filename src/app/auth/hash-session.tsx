"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Email mời từ Supabase (luồng implicit) trả token trong phần #... của URL,
// máy chủ không đọc được nên xử lý ở trình duyệt rồi chuyển sang trang đặt mật khẩu.
async function consumeHash(): Promise<"ok" | "expired" | "failed" | null> {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  if (hash.get("error_description")) return "expired";
  const access_token = hash.get("access_token");
  const refresh_token = hash.get("refresh_token");
  if (!access_token || !refresh_token) return null;
  history.replaceState(null, "", window.location.pathname);
  const { error } = await createClient().auth.setSession({ access_token, refresh_token });
  return error ? "failed" : "ok";
}

export function HashSession() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    consumeHash().then((r) => {
      if (r === "ok") router.replace("/auth/dat-mat-khau");
      else if (r === "expired") setMsg("Link trong email đã hết hạn hoặc đã dùng. Hãy bấm “Quên mật khẩu”.");
      else if (r === "failed") setMsg("Không xác thực được link email, hãy thử lại.");
    });
  }, [router]);
  return msg ? <p role="alert" className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">{msg}</p> : null;
}
