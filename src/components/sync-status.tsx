"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { flush, onQueueChange, pendingCount } from "@/lib/offline-queue";

// Thanh trạng thái mạng + số thao tác chờ gửi; tự đồng bộ khi có mạng lại.
export function SyncStatus() {
  const supabase = useMemo(() => createClient(), []);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [err, setErr] = useState<string | undefined>();

  useEffect(() => {
    const refresh = () => { pendingCount().then(setPending); };
    const sync = () => { flush(supabase).then((r) => { setPending(r.left); setErr(r.error); }); };
    const on = () => { setOnline(true); sync(); };
    const off = () => setOnline(false);
    const init = setTimeout(() => { setOnline(navigator.onLine); if (navigator.onLine) sync(); else refresh(); }, 0);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const unsub = onQueueChange(refresh);
    const timer = setInterval(() => { if (navigator.onLine) sync(); }, 30000);
    return () => {
      clearTimeout(init); clearInterval(timer); unsub();
      window.removeEventListener("online", on); window.removeEventListener("offline", off);
    };
  }, [supabase]);

  if (online && pending === 0) return null;
  return (
    <div className={`sticky top-0 z-10 px-4 py-2 text-center text-sm ${online ? "bg-amber-100 text-amber-900" : "bg-stone-800 text-white"}`}>
      {online
        ? `Đang gửi ${pending} thao tác đã lưu khi mất mạng…`
        : `Mất mạng – dữ liệu được lưu trên máy${pending ? ` (${pending} thao tác chờ gửi)` : ""}, sẽ tự gửi khi có mạng.`}
      {err && <div className="text-red-700">Có thao tác bị máy chủ từ chối: {err}</div>}
    </div>
  );
}
