"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Email mời từ Supabase (luồng implicit) trả token trong phần #... của URL,
// máy chủ không đọc được nên xử lý ở trình duyệt rồi chuyển sang trang đặt mật khẩu.
export function HashSession() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    const errDesc = hash.get("error_description");
    if (errDesc) { setMsg("Link trong email đã hết hạn hoặc đã dùng. Hãy bấm “Quên mật khẩu”."); return; }
    if (!access_token || !refresh_token) return;
    history.replaceState(null, "", window.location.pathname);
    createClient().auth.setSession({ access_token, refresh_token }).then(({ error }) => {
      if (error) setMsg("Không xác thực được link email, hãy thử lại.");
      else window.location.assign("/auth/dat-mat-khau");
    });
  }, []);
  return msg ? <p role="alert" className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">{msg}</p> : null;
}
