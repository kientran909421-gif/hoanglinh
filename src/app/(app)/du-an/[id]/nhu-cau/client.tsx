"use client";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sendToCustomerAgent, confirmFact, saveManualFact, saveManualFacts, type AgentState } from "./actions";
import { DictateButton } from "@/components/dictate-button";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage } from "@/lib/image";

// Chế độ AI: gõ/dán ghi chú, đọc bằng giọng nói, hoặc chụp/tải ảnh ghi chú viết tay.
export function AgentInput({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState<AgentState, FormData>(sendToCustomerAgent, {});
  const supabase = useMemo(() => createClient(), []);
  const ref = useRef<HTMLFormElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const [images, setImages] = useState<{ path: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState<string | null>(null);
  useEffect(() => {
    if (!state.ok) return;
    ref.current?.reset();
    // Sau khi gửi thành công thì xoá danh sách ảnh đã chọn
    queueMicrotask(() => setImages([]));
  }, [state]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setUpErr(null); setUploading(true);
    try {
      const added: { path: string; url: string }[] = [];
      for (const f of Array.from(files).slice(0, 6 - images.length)) {
        const blob = await shrinkImage(f, 1600, 0.85);
        const path = `${projectId}/ghi-chu-nhu-cau/${crypto.randomUUID()}.jpg`;
        const { error } = await supabase.storage.from("project-files").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw new Error(error.message);
        added.push({ path, url: URL.createObjectURL(blob) });
      }
      setImages((cur) => [...cur, ...added]);
    } catch (e) {
      setUpErr("Không tải được ảnh: " + (e as Error).message + ". Cần có mạng để dùng AI.");
    } finally { setUploading(false); }
  }

  return (
    <form ref={ref} action={action} className="space-y-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="images" value={JSON.stringify(images.map((i) => i.path))} />
      <textarea ref={ta} name="text" rows={4} className="input" placeholder="Chép lời khách, dán ghi chú, bấm 🎤 để đọc, hoặc chụp ảnh trang ghi chú viết tay. Ví dụ: Khách muốn nhà 3 tầng, 4 phòng ngủ, có phòng thờ trên tầng 3…" />
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((im) => (
            <div key={im.path} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={im.url} alt="Ảnh ghi chú" className="h-20 w-20 rounded border object-cover" />
              <button type="button" onClick={() => setImages(images.filter((x) => x.path !== im.path))} className="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs text-red-700 shadow">✕</button>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={pending || uploading}>{pending ? "AI đang tổng hợp…" : "Gửi cho AI tổng hợp"}</button>
        <DictateButton onText={(t) => { if (ta.current) ta.current.value = (ta.current.value ? ta.current.value + " " : "") + t; }} />
        <label className="btn-secondary cursor-pointer text-sm">
          {uploading ? "Đang tải ảnh…" : "📷 Ảnh ghi chú"}
          <input type="file" accept="image/*" multiple className="hidden" disabled={uploading || images.length >= 6} onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {(state.error || upErr) && <p role="alert" className="text-sm text-red-700">{state.error ?? upErr}</p>}
      </div>
    </form>
  );
}

// Chế độ nhập tay: một ô cho mỗi mục checklist, một nút "Lưu tất cả".
export type ManualItem = {
  code: string; label: string; required: boolean; unit: string | null; options: string[] | null; data_type: string;
  current: string; proposed: string | null; photos: { id: string; url: string; title: string }[];
};
export function ManualForm({ projectId, userId, groups }: { projectId: string; userId: string; groups: { name: string; items: ManualItem[] }[] }) {
  const [state, action, pending] = useActionState<AgentState & { saved?: number }, FormData>(saveManualFacts, {});
  const initial = useMemo(() => Object.fromEntries(groups.flatMap((g) => g.items.map((i) => [i.code, i.current]))), [groups]);
  const [vals, setVals] = useState<Record<string, string>>(initial);
  // Sau khi lưu, máy chủ trả dữ liệu mới: đồng bộ lại giá trị gốc
  const [base, setBase] = useState(initial);
  if (base !== initial) { setBase(initial); setVals(initial); }
  const changed = Object.entries(vals).filter(([k, v]) => v.trim() && v.trim() !== (initial[k] ?? ""));
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="entries" value={JSON.stringify(changed.map(([item_code, value]) => ({ item_code, value: value.trim() })))} />
      {groups.map((g) => (
        <div key={g.name}>
          <h2 className="mb-2 font-semibold">{g.name}</h2>
          <ul className="space-y-3 text-sm">
            {g.items.map((i) => {
              const dirty = (vals[i.code] ?? "").trim() !== (initial[i.code] ?? "") && (vals[i.code] ?? "").trim() !== "";
              return (
                <li key={i.code}>
                  <div className="flex items-start justify-between gap-2">
                    <span>{i.label}{i.required && <span className="text-red-700"> *</span>}{i.unit ? <span className="text-stone-500"> ({i.unit})</span> : null}</span>
                    {i.proposed && !i.current && (
                      <button type="button" onClick={() => setVals({ ...vals, [i.code]: i.proposed! })} className="shrink-0 rounded bg-amber-50 px-1.5 text-left text-xs text-amber-800" title="Bấm để dùng đề xuất này">AI đề xuất: {i.proposed}</button>
                    )}
                  </div>
                  {i.data_type === "photo" ? (
                    <PhotoField projectId={projectId} userId={userId} code={i.code} label={i.label} photos={i.photos} />
                  ) : i.options?.length ? (
                    <select value={vals[i.code] ?? ""} onChange={(e) => setVals({ ...vals, [i.code]: e.target.value })} className={`input mt-1 py-1 text-sm ${dirty ? "border-amber-400 bg-amber-50/40" : ""}`}>
                      <option value="">— Chọn —</option>
                      {i.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      {vals[i.code] && !i.options.includes(vals[i.code]) && <option value={vals[i.code]}>{vals[i.code]}</option>}
                    </select>
                  ) : (
                    <input value={vals[i.code] ?? ""} onChange={(e) => setVals({ ...vals, [i.code]: e.target.value })} className={`input mt-1 py-1 text-sm ${dirty ? "border-amber-400 bg-amber-50/40" : ""}`} />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-stone-200 bg-white/95 px-4 py-3">
        <button className="btn-primary" disabled={pending || changed.length === 0}>{pending ? "Đang lưu…" : `Lưu tất cả${changed.length ? ` (${changed.length} mục)` : ""}`}</button>
        {changed.length > 0 && !pending && <span className="text-xs text-amber-800">Có {changed.length} mục chưa lưu</span>}
        {state.error && <span role="alert" className="text-sm text-red-700">{state.error}</span>}
        {state.ok && changed.length === 0 && <span className="text-sm text-green-800">Đã lưu {state.saved} mục.</span>}
      </div>
    </form>
  );
}

export function ConfirmFact({ projectId, factId, value }: { projectId: string; factId: string; value: string }) {
  const [state, action, pending] = useActionState<AgentState, FormData>(confirmFact, {});
  const [editing, setEditing] = useState(false);
  return (
    <form action={action} className="mt-1 flex flex-wrap items-center gap-2">
      <input type="hidden" name="project_id" value={projectId} />
      <input type="hidden" name="fact_id" value={factId} />
      {editing ? <input name="value" defaultValue={value} className="input max-w-xs py-1 text-sm" /> : <input type="hidden" name="value" value={value} />}
      <button className="btn-primary px-2 py-1 text-xs" disabled={pending}>{editing ? "Lưu" : "Đúng, khách đã nói"}</button>
      {!editing && <button type="button" onClick={() => setEditing(true)} className="btn-secondary px-2 py-1 text-xs">Sửa</button>}
      {state.error && <span role="alert" className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}

// Mục kiểu ảnh (vd. ảnh công trình tham khảo khách thích): tải ảnh lên, lưu thành tài liệu dự án.
export function PhotoField({ projectId, userId, code, label, photos }: {
  projectId: string; userId: string; code: string; label: string; photos: { id: string; url: string; title: string }[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    try {
      let n = 0;
      for (const f of Array.from(files).slice(0, 10)) {
        const blob = await shrinkImage(f);
        const path = `${projectId}/ghi-chu-nhu-cau/tham-khao/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from("project-files").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (up.error) throw new Error(up.error.message);
        const docId = crypto.randomUUID();
        const d = await supabase.from("documents").insert({ id: docId, project_id: projectId, kind: "photo", discipline: "nhu_cau", item_code: code, title: `${label} – ${f.name}`, created_by: userId });
        if (d.error) throw new Error(d.error.message);
        const v = await supabase.from("document_versions").insert({ document_id: docId, version: 1, storage_path: path, mime: "image/jpeg", size_bytes: blob.size, uploaded_by: userId });
        if (v.error) throw new Error(v.error.message);
        n++;
      }
      // Ghi nhận mục checklist đã có ảnh (dữ liệu khách cung cấp)
      const fd = new FormData();
      fd.set("project_id", projectId); fd.set("item_code", code); fd.set("value", `${photos.length + n} ảnh tham khảo`);
      const r = await saveManualFact({}, fd);
      if (r.error) throw new Error(r.error);
      router.refresh();
    } catch (e) {
      setErr("Không tải được ảnh: " + (e as Error).message);
    } finally { setBusy(false); }
  }
  return (
    <div className="mt-1 space-y-2">
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => (
            <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={p.title}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.title} className="h-24 w-24 rounded border object-cover" />
            </a>
          ))}
        </div>
      )}
      <label className="btn-secondary inline-block cursor-pointer text-sm">
        {busy ? "Đang tải ảnh…" : "📷 Tải ảnh lên"}
        <input type="file" accept="image/*" multiple className="hidden" disabled={busy} onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
      </label>
      {err && <p role="alert" className="text-xs text-red-700">{err}</p>}
    </div>
  );
}
