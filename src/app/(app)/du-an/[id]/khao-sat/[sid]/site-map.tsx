"use client";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { runOrQueue } from "@/lib/offline-queue";

export type Marker = { id: string; x: number; y: number; label: string; note: string | null };

// Sơ đồ hiện trạng: chạm lên ảnh sơ đồ đất (hoặc lưới trống) để đánh dấu vị trí cột điện, cống, cây, vết nứt…
export function SiteMap({ surveyId, userId, editable, background, initial }: {
  surveyId: string; userId: string; editable: boolean; background: string | null; initial: Marker[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const [markers, setMarkers] = useState(initial);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function place(e: React.MouseEvent<HTMLDivElement>) {
    if (!editable) return;
    const r = e.currentTarget.getBoundingClientRect();
    setDraft({ x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
    setError(null);
  }

  async function save() {
    if (!draft || !label.trim()) { setError("Nhập tên điểm đánh dấu."); return; }
    const row = { id: crypto.randomUUID(), client_id: crypto.randomUUID(), survey_id: surveyId, x: draft.x, y: draft.y, label: label.trim(), note: note.trim() || null, created_by: userId };
    try {
      await runOrQueue(supabase, { kind: "insert", table: "site_markers", row, conflict: "id" });
      setMarkers((m) => [...m, row]); setDraft(null); setLabel(""); setNote("");
    } catch (e) { setError("Lỗi lưu: " + ((e as { message?: string }).message ?? "")); }
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">Sơ đồ hiện trạng</h2>
      <p className="text-sm text-stone-600">
        {background ? "Nền là ảnh sơ đồ đất đã chụp." : "Chưa có ảnh sơ đồ đất (mục A), đang dùng lưới trống."} Chạm vào vị trí để đánh dấu cột điện, cống, cây, vết nứt… Đây là sơ đồ minh hoạ, không thay số đo.
      </p>
      <div onClick={place} className={`relative aspect-[4/3] w-full overflow-hidden rounded border border-stone-300 bg-white ${editable ? "cursor-crosshair" : ""}`}
        style={background ? { backgroundImage: `url(${background})`, backgroundSize: "contain", backgroundRepeat: "no-repeat", backgroundPosition: "center" }
          : { backgroundImage: "linear-gradient(#e7e5e4 1px, transparent 1px), linear-gradient(90deg, #e7e5e4 1px, transparent 1px)", backgroundSize: "5% 6.67%" }}>
        {markers.map((m, i) => (
          <div key={m.id} title={m.note ?? m.label} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white shadow">{i + 1}</span>
          </div>
        ))}
        {draft && <span className="absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-red-600 bg-white/70" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }} />}
      </div>
      {draft && (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Tên điểm (vd: Cột điện)" className="input" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú" className="input" />
          <div className="flex gap-2">
            <button type="button" onClick={save} className="btn-primary">Lưu điểm</button>
            <button type="button" onClick={() => setDraft(null)} className="btn-secondary">Huỷ</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {markers.length > 0 && (
        <ol className="list-decimal pl-5 text-sm">{markers.map((m) => <li key={m.id}><b>{m.label}</b>{m.note && <> – {m.note}</>}</li>)}</ol>
      )}
    </section>
  );
}
