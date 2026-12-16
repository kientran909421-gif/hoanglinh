// Service worker: giữ giao diện đã mở để dùng được khi mất mạng ở công trường.
// Dữ liệu ghi khi offline do hàng đợi IndexedDB trong trang xử lý, không qua đây.
const CACHE = "hl-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/auth/") || url.pathname.startsWith("/login")) return;

  // File tĩnh có mã băm: lấy cache trước.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // Trang và dữ liệu trang: mạng trước, mất mạng thì dùng bản đã lưu.
  e.respondWith(fetch(req).then((res) => {
    if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then((hit) => hit || new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><body style='font-family:sans-serif;padding:2rem'><h1>Đang mất mạng</h1><p>Trang này chưa được mở khi có mạng nên chưa lưu trên máy. Hãy mở phiếu khảo sát một lần khi có mạng trước khi ra công trường.</p>",
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }))));
});
