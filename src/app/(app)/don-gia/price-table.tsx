"use client";
import { useActionState, useMemo, useState } from "react";
import { savePrices, type BatchState } from "./actions";
import { PRICE_CATEGORIES, vnd } from "@/lib/labels";

export type PriceRow = {
  id: string; category: string; name: string; spec: string; brand: string; supplier: string; unit: string;
  unit_price: string; region: string; valid_from: string; valid_to: string; source: string; note: string;
};
type Row = PriceRow & { key: string };
const FIELDS: (keyof PriceRow)[] = ["category", "name", "spec", "brand", "supplier", "unit", "unit_price", "region", "valid_from", "valid_to", "source", "note"];
const fmtDate = (d: string) => (d ? d.split("-").reverse().join("/") : "");

export function PriceTable({ rows: initialRows, today, editable }: { rows: PriceRow[]; today: string; editable: boolean }) {
  const [state, action, pending] = useActionState<BatchState, FormData>(savePrices, {});
  const original = useMemo(() => new Map(initialRows.map((r) => [r.id, r])), [initialRows]);
  const [rows, setRows] = useState<Row[]>(() => initialRows.map((r) => ({ ...r, key: r.id })));
  const [editing, setEditing] = useState<Set<string>>(new Set());
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  // Sau khi lưu thành công, máy chủ gửi danh sách mới: làm mới bảng
  const [base, setBase] = useState(initialRows);
  if (base !== initialRows) {
    setBase(initialRows);
    setRows(initialRows.map((r) => ({ ...r, key: r.id })));
    setEditing(new Set()); setDeleted(new Set());
  }

  const isChanged = (r: Row) => !r.id || FIELDS.some((f) => r[f] !== original.get(r.id)?.[f]);
  const changed = rows.filter((r) => !deleted.has(r.key) && isChanged(r));
  const delIds = rows.filter((r) => r.id && deleted.has(r.key)).map((r) => r.id);
  const dirty = changed.length + delIds.length;

  const set = (key: string, f: keyof PriceRow, v: string) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [f]: v } : r)));
  const toggle = (s: Set<string>, k: string) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const addRow = () => {
    const key = `new-${crypto.randomUUID()}`;
    const last = rows.find((r) => !r.id); // chép nhóm/nguồn/ngày từ dòng mới trước cho nhanh
    setRows((rs) => [{ id: "", key, category: cat || last?.category || "vat_lieu", name: "", spec: "", brand: "", supplier: last?.supplier ?? "", unit: "",
      unit_price: "", region: last?.region ?? "Bắc Ninh", valid_from: last?.valid_from ?? today, valid_to: "", source: last?.source ?? "", note: "" }, ...rs]);
    setEditing((s) => new Set(s).add(key));
  };
  const remove = (r: Row) => {
    if (!r.id) { setRows((rs) => rs.filter((x) => x.key !== r.key)); return; }
    setDeleted((s) => toggle(s, r.key));
  };
  const cancel = (r: Row) => {
    const o = original.get(r.id);
    if (o) setRows((rs) => rs.map((x) => (x.key === r.key ? { ...o, key: r.key } : x)));
    setEditing((s) => toggle(s, r.key));
  };

  const needle = q.trim().toLowerCase();
  const visible = rows.filter((r) => (!cat || r.category === cat) &&
    (!needle || !r.id || [r.name, r.spec, r.brand, r.supplier, r.source].join(" ").toLowerCase().includes(needle)));
  const inp = "w-full rounded border border-stone-300 px-1.5 py-1 text-sm";

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="rows" value={JSON.stringify(changed.map(({ key, ...r }) => ({ key, ...r })))} />
      <input type="hidden" name="deletes" value={JSON.stringify(delIds)} />
      <div className="flex flex-wrap items-center gap-2">
        {editable && <button type="button" onClick={addRow} className="btn-primary">+ Thêm dòng</button>}
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="input w-auto py-1 text-sm">
          <option value="">Tất cả nhóm</option>
          {Object.entries(PRICE_CATEGORIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên, quy cách, NCC, nguồn…" className="input w-64 py-1 text-sm" />
        <span className="text-xs text-stone-500">{visible.filter((r) => r.id).length} dòng</span>
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-stone-50 text-left text-xs text-stone-500">
            <tr>
              <th className="px-2 py-2">Nhóm</th><th className="px-2 py-2">Tên *</th><th className="px-2 py-2">Quy cách / hãng / NCC</th>
              <th className="px-2 py-2">ĐVT *</th><th className="px-2 py-2 text-right">Đơn giá (đ, chưa VAT) *</th>
              <th className="px-2 py-2">Hiệu lực / khu vực *</th><th className="px-2 py-2">Nguồn giá *</th>
              {editable && <th className="px-2 py-2 text-right">Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-stone-500">Chưa có đơn giá nào. Bấm “+ Thêm dòng” và nhập từ báo giá nhà cung cấp hoặc công bố giá.</td></tr>}
            {visible.map((r) => {
              const ed = editing.has(r.key);
              const del = deleted.has(r.key);
              const ch = !del && isChanged(r);
              const expired = r.valid_to && r.valid_to < today;
              const err = state.rowErrors?.[r.key];
              return (
                <tr key={r.key} className={`border-t border-stone-100 align-top ${del ? "bg-red-50 text-stone-400 line-through" : ch ? "bg-amber-50/60" : expired ? "text-stone-400" : ""}`}
                  onDoubleClick={() => editable && !del && !ed && setEditing((s) => new Set(s).add(r.key))}>
                  {ed && !del ? (
                    <>
                      <td className="px-2 py-1.5"><select value={r.category} onChange={(e) => set(r.key, "category", e.target.value)} className={inp}>{Object.entries(PRICE_CATEGORIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
                      <td className="px-2 py-1.5"><input autoFocus={!r.id} value={r.name} onChange={(e) => set(r.key, "name", e.target.value)} className={inp} placeholder="Thép CB300 D10" />
                        <input value={r.note} onChange={(e) => set(r.key, "note", e.target.value)} className={`${inp} mt-1 text-xs`} placeholder="Ghi chú" />
                        {err && <p className="mt-1 text-xs text-red-700 no-underline">{err}</p>}</td>
                      <td className="space-y-1 px-2 py-1.5"><input value={r.spec} onChange={(e) => set(r.key, "spec", e.target.value)} className={inp} placeholder="Quy cách" />
                        <input value={r.brand} onChange={(e) => set(r.key, "brand", e.target.value)} className={inp} placeholder="Thương hiệu" />
                        <input value={r.supplier} onChange={(e) => set(r.key, "supplier", e.target.value)} className={inp} placeholder="Nhà cung cấp" /></td>
                      <td className="w-20 px-2 py-1.5"><input value={r.unit} onChange={(e) => set(r.key, "unit", e.target.value)} className={inp} placeholder="kg, m3…" /></td>
                      <td className="w-36 px-2 py-1.5"><input value={r.unit_price} onChange={(e) => set(r.key, "unit_price", e.target.value)} inputMode="decimal" className={`${inp} text-right font-mono`} /></td>
                      <td className="w-40 space-y-1 px-2 py-1.5"><input type="date" value={r.valid_from} onChange={(e) => set(r.key, "valid_from", e.target.value)} className={inp} title="Áp dụng từ" />
                        <input type="date" value={r.valid_to} onChange={(e) => set(r.key, "valid_to", e.target.value)} className={inp} title="Hết hạn (để trống nếu chưa có)" />
                        <input value={r.region} onChange={(e) => set(r.key, "region", e.target.value)} className={inp} placeholder="Khu vực" /></td>
                      <td className="px-2 py-1.5"><textarea value={r.source} onChange={(e) => set(r.key, "source", e.target.value)} rows={3} className={inp} placeholder="Báo giá NCC X số 12/2026; hoặc Công bố giá Sở XD Bắc Ninh tháng 11/2026" /></td>
                    </>
                  ) : (
                    <>
                      <td className="px-2 py-2">{PRICE_CATEGORIES[r.category]}</td>
                      <td className="px-2 py-2">{r.name}{r.note && <div className="text-xs text-stone-500">{r.note}</div>}{err && <p className="text-xs text-red-700">{err}</p>}</td>
                      <td className="px-2 py-2 text-xs text-stone-600">{[r.spec, r.brand, r.supplier].filter(Boolean).join(" · ")}</td>
                      <td className="px-2 py-2">{r.unit}</td>
                      <td className="px-2 py-2 text-right font-mono">{r.unit_price && !Number.isNaN(Number(r.unit_price)) ? vnd(Number(r.unit_price)) : r.unit_price}</td>
                      <td className="px-2 py-2 text-xs">{fmtDate(r.valid_from)}{r.valid_to ? ` – ${fmtDate(r.valid_to)}` : ""}{expired && " (hết hạn)"}<div>{r.region}</div></td>
                      <td className="px-2 py-2 text-xs">{r.source}</td>
                    </>
                  )}
                  {editable && (
                    <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs no-underline">
                      {!del && (ed
                        ? r.id && <button type="button" onClick={() => cancel(r)} className="rounded px-2 py-1 text-stone-600 hover:bg-stone-100">Huỷ sửa</button>
                        : <button type="button" onClick={() => setEditing((s) => new Set(s).add(r.key))} className="rounded px-2 py-1 text-blue-700 hover:bg-blue-50">Sửa</button>)}
                      <button type="button" onClick={() => remove(r)} className="rounded px-2 py-1 text-red-700 hover:bg-red-50">{del ? "Bỏ xoá" : "Xoá"}</button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded border border-stone-200 bg-white/95 px-4 py-3 shadow-sm">
          <button className="btn-primary" disabled={pending || dirty === 0}>{pending ? "Đang lưu…" : `Lưu thay đổi${dirty ? ` (${dirty})` : ""}`}</button>
          {dirty > 0 && !pending && <span className="text-xs text-amber-800">{changed.length ? `${changed.length} dòng thêm/sửa` : ""}{changed.length && delIds.length ? ", " : ""}{delIds.length ? `${delIds.length} dòng xoá` : ""} chưa lưu</span>}
          {state.error && <span role="alert" className="text-sm text-red-700">{state.error}</span>}
          {state.ok && dirty === 0 && <span className="text-sm text-green-800">{state.msg}</span>}
          <span className="ml-auto text-xs text-stone-500">Mẹo: nháy đúp vào dòng để sửa nhanh.</span>
        </div>
      )}
    </form>
  );
}
