"use client";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { runOrQueue } from "@/lib/offline-queue";
import { DictateButton } from "@/components/dictate-button";
import { type SurveyItem, type SurveyFact, type SurveyPhoto, SOURCE_LABEL, isVisible, surveyGaps, valueText } from "@/lib/survey";

type Props = {
  projectId: string; surveyId: string; userId: string; editable: boolean;
  items: SurveyItem[]; facts: SurveyFact[]; photos: SurveyPhoto[]; photoUrls: Record<string, string>;
};

// Ảnh chụp điện thoại thường 4–8 MB: thu nhỏ cạnh dài về 2000px, JPEG 0.85 trước khi tải lên.
async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size < 1_500_000) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return await new Promise((res) => canvas.toBlob((b) => res(b ?? file), "image/jpeg", 0.85));
}

export function SurveyForm(p: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [facts, setFacts] = useState(() => new Map(p.facts.map((f) => [f.item_code, f])));
  const [photos, setPhotos] = useState(p.photos);
  const [urls, setUrls] = useState(p.photoUrls);
  const [open, setOpen] = useState<string | null>(p.items[0]?.group_code ?? null);

  const values = useMemo(() => new Map([...facts].map(([k, f]) => [k, valueText(f.value)])), [facts]);
  const gaps = useMemo(() => surveyGaps(p.items, [...facts.values()], photos), [p.items, facts, photos]);
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; items: SurveyItem[] }>();
    for (const it of p.items) {
      if (!m.has(it.group_code)) m.set(it.group_code, { name: it.group_name, items: [] });
      m.get(it.group_code)!.items.push(it);
    }
    return [...m.entries()];
  }, [p.items]);

  async function saveValue(item: SurveyItem, raw: string, source: string, note: string): Promise<string | null> {
    const prev = facts.get(item.code);
    let value: string | number = raw.trim();
    if (!value) return "Chưa nhập giá trị.";
    if (item.data_type === "number") {
      const n = Number(raw.replace(",", "."));
      if (!Number.isFinite(n) || n < 0) return "Phải là số không âm (dùng dấu chấm hoặc phẩy thập phân).";
      value = n;
    }
    if (prev && valueText(prev.value) === String(value) && prev.source === source) return null;
    const row = {
      id: crypto.randomUUID(), client_id: crypto.randomUUID(), project_id: p.projectId, survey_id: p.surveyId, item_code: item.code,
      value, unit: item.unit, source, verify: "chua_xac_minh", note: note.trim() || null,
      supersedes: prev?.id ?? null, created_by: p.userId,
    };
    try {
      await runOrQueue(supabase, { kind: "insert", table: "facts", row, conflict: "id" });
    } catch (e) {
      const m = (e as { message?: string }).message ?? "";
      return m.includes("row-level") ? "Bạn không có quyền ghi phiếu này." : "Lỗi lưu: " + m;
    }
    const local: SurveyFact = { id: row.id, item_code: item.code, value, unit: item.unit, source, verify: "chua_xac_minh", note: row.note, created_at: new Date().toISOString() };
    setFacts((m) => new Map(m).set(item.code, local));
    return null;
  }

  async function uploadPhoto(item: SurveyItem, file: File): Promise<string | null> {
    const blob = await shrinkImage(file);
    const ext = blob.type === "image/jpeg" ? "jpg" : (file.name.split(".").pop() ?? "bin").toLowerCase();
    const path = `${p.projectId}/survey/${p.surveyId}/${item.code}/${crypto.randomUUID()}.${ext}`;
    const docId = crypto.randomUUID();
    const title = `${item.label} – ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`;
    try {
      // Thứ tự: tải file → bản ghi tài liệu → phiên bản. Mất mạng thì cả ba vào hàng đợi theo đúng thứ tự.
      await runOrQueue(supabase, { kind: "upload", path, blob, contentType: blob.type || file.type });
      await runOrQueue(supabase, { kind: "insert", table: "documents", conflict: "id", row: {
        id: docId, project_id: p.projectId, survey_id: p.surveyId, item_code: item.code, kind: "photo",
        discipline: "khao_sat", title, created_by: p.userId } });
      await runOrQueue(supabase, { kind: "insert", table: "document_versions", conflict: "id", row: {
        id: crypto.randomUUID(), document_id: docId, version: 1, storage_path: path, mime: blob.type, size_bytes: blob.size, uploaded_by: p.userId } });
    } catch (e) {
      return "Lưu ảnh lỗi: " + ((e as { message?: string }).message ?? "");
    }
    const doc = { id: docId, title };
    setPhotos((ps) => [...ps, { id: doc.id, item_code: item.code, title: doc.title, storage_path: path }]);
    setUrls((u) => ({ ...u, [doc.id]: URL.createObjectURL(blob) }));
    return null;
  }

  return (
    <div className="space-y-3">
      <section className={`card ${gaps.length ? "border-amber-200 bg-amber-50/40" : "border-green-200 bg-green-50/40"}`}>
        <h2 className="font-semibold">{gaps.length ? `Còn thiếu ${gaps.length} mục bắt buộc` : "Đã đủ các mục bắt buộc"}</h2>
        {gaps.length > 0 && (
          <ul className="mt-1 list-disc pl-5 text-sm">
            {gaps.slice(0, 12).map((g) => <li key={g.code + g.kind}>{g.group}: {g.label}{g.kind === "photo" ? " (thiếu ảnh)" : ""}</li>)}
            {gaps.length > 12 && <li>… và {gaps.length - 12} mục khác</li>}
          </ul>
        )}
      </section>
      {groups.map(([code, g]) => {
        const visible = g.items.filter((it) => isVisible(it, values));
        const done = visible.filter((it) => (it.data_type === "photo" ? photos.some((ph) => ph.item_code === it.code) : values.get(it.code))).length;
        return (
          <section key={code} className="card p-0">
            <button type="button" onClick={() => setOpen(open === code ? null : code)} className="flex w-full items-center justify-between p-4 text-left">
              <span className="font-semibold">{code}. {g.name}</span>
              <span className="text-sm text-stone-500">{done}/{visible.length}</span>
            </button>
            {open === code && (
              <div className="divide-y divide-stone-100 border-t border-stone-100">
                {visible.map((it) => (
                  <ItemRow key={it.code} item={it} fact={facts.get(it.code)} editable={p.editable}
                    photos={photos.filter((ph) => ph.item_code === it.code)} urls={urls}
                    onSave={saveValue} onPhoto={uploadPhoto} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ItemRow({ item, fact, editable, photos, urls, onSave, onPhoto }: {
  item: SurveyItem; fact?: SurveyFact; editable: boolean; photos: SurveyPhoto[]; urls: Record<string, string>;
  onSave: (i: SurveyItem, v: string, s: string, n: string) => Promise<string | null>;
  onPhoto: (i: SurveyItem, f: File) => Promise<string | null>;
}) {
  const [val, setVal] = useState(valueText(fact?.value));
  const [source, setSource] = useState(fact?.source ?? (item.code.startsWith("E.") || item.code === "A.dien_tich_so" ? "tai_lieu" : "do_thuc_te"));
  const [note, setNote] = useState(fact?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(fn: () => Promise<string | null>, okText: string) {
    setBusy(true); setMsg(null);
    try {
      const err = await fn();
      setMsg(err ? { ok: false, text: err } : { ok: true, text: okText });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Lỗi không xác định" });
    } finally { setBusy(false); }
  }

  function gps() {
    if (!navigator.geolocation) { setMsg({ ok: false, text: "Thiết bị không hỗ trợ GPS." }); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => setVal(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)} (±${Math.round(pos.coords.accuracy)} m)`),
      () => setMsg({ ok: false, text: "Không lấy được vị trí. Kiểm tra quyền vị trí của trình duyệt." }),
      { enableHighAccuracy: true, timeout: 15000 });
  }

  const isPhoto = item.data_type === "photo";
  return (
    <div className="space-y-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <label className="text-sm font-medium" htmlFor={`f-${item.code}`}>
          {item.label}{item.unit ? ` (${item.unit})` : ""}{item.required && <span className="text-red-700"> *</span>}
        </label>
        {fact && <span className="shrink-0 rounded bg-stone-100 px-1.5 text-xs text-stone-600">{SOURCE_LABEL[fact.source]}</span>}
      </div>
      {item.help && <p className="text-xs text-stone-500">{item.help}</p>}
      {!isPhoto && editable && (
        <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
          {item.data_type === "choice" && item.options ? (
            <select id={`f-${item.code}`} value={val} onChange={(e) => setVal(e.target.value)} className="input">
              <option value="">— Chọn —</option>
              {item.options.map((o) => <option key={o}>{o}</option>)}
            </select>
          ) : item.data_type === "text" && !item.code.endsWith("toa_do") ? (
            <textarea id={`f-${item.code}`} rows={2} value={val} onChange={(e) => setVal(e.target.value)} className="input" />
          ) : (
            <div className="flex gap-2">
              <input id={`f-${item.code}`} value={val} onChange={(e) => setVal(e.target.value)}
                inputMode={item.data_type === "number" ? "decimal" : "text"} type={item.data_type === "date" ? "date" : "text"} className="input" />
              {item.code.endsWith("toa_do") && <button type="button" onClick={gps} className="btn-secondary whitespace-nowrap text-xs">Lấy GPS</button>}
            </div>
          )}
          <select value={source} onChange={(e) => setSource(e.target.value)} className="input text-sm" aria-label="Nguồn dữ liệu">
            {["do_thuc_te", "khach_cung_cap", "tai_lieu"].map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (không bắt buộc)" className="input text-sm sm:col-span-2" />
          <div className="sm:col-span-2">
            <DictateButton onText={(t) => item.data_type === "text" && !item.code.endsWith("toa_do") ? setVal((v) => (v ? v + " " : "") + t) : setNote((n) => (n ? n + " " : "") + t)} />
          </div>
          <div className="sm:col-span-2">
            <button type="button" disabled={busy} onClick={() => run(() => onSave(item, val, source, note), "Đã lưu")} className="btn-primary text-sm">{busy ? "Đang lưu…" : "Lưu"}</button>
          </div>
        </div>
      )}
      {!isPhoto && !editable && <p className="text-sm">{valueText(fact?.value) || "—"}</p>}
      {(isPhoto || item.requires_photo) && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {photos.map((ph) => urls[ph.id] && (
              <a key={ph.id} href={urls[ph.id]} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urls[ph.id]} alt={ph.title} className="h-20 w-20 rounded object-cover" />
              </a>
            ))}
          </div>
          {editable && (
            <label className="btn-secondary inline-block cursor-pointer text-sm">
              {busy ? "Đang tải ảnh…" : "📷 Chụp / chọn ảnh"}
              <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run(() => onPhoto(item, f), "Đã tải ảnh"); }} />
            </label>
          )}
        </div>
      )}
      {msg && <p role={msg.ok ? undefined : "alert"} className={`text-xs ${msg.ok ? "text-green-800" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
