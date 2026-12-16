"use client";
import { useEffect, useRef, useState } from "react";

// Nói thành chữ bằng nhận dạng giọng nói tiếng Việt có sẵn trong trình duyệt (Chrome, Safari).
// Cần có mạng; không hỗ trợ thì nút tự ẩn. Kết quả chỉ là bản nháp để người dùng đọc lại.
type Rec = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void;
};
type RecCtor = new () => Rec;

function getCtor(): RecCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function DictateButton({ onText }: { onText: (text: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);

  useEffect(() => { const t = setTimeout(() => setSupported(Boolean(getCtor())), 0); return () => clearTimeout(t); }, []);

  function toggle() {
    if (listening) { rec.current?.stop(); return; }
    const Ctor = getCtor();
    if (!Ctor) return;
    if (!navigator.onLine) { setError("Cần có mạng để chuyển giọng nói thành chữ."); return; }
    const r = new Ctor();
    r.lang = "vi-VN"; r.interimResults = false; r.continuous = true;
    r.onresult = (e) => {
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) text += e.results[i][0].transcript;
      if (text.trim()) onText(text.trim());
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "Chưa cho phép dùng micro." : "Không nhận được giọng nói, thử lại.");
    r.onend = () => setListening(false);
    setError(null); rec.current = r; r.start(); setListening(true);
  }

  if (!supported) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={toggle} className={`btn-secondary px-2 py-1 text-xs ${listening ? "border-red-400 text-red-700" : ""}`}>
        {listening ? "■ Dừng ghi" : "🎤 Nói"}
      </button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </span>
  );
}
