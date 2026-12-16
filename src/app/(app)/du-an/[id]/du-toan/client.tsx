"use client";
import { useActionState, useMemo, useState } from "react";
import { createBoq, saveLine, createQuote, saveSection, submitQuote, type BState } from "./actions";
import { evalFormula } from "@/lib/formula";
import { vnd } from "@/lib/labels";

export type Param = { key: string; label: string; unit?: string };
export type Line = {
  id: string; code: string; name: string; group_no: number; unit: string; formula: string | null; params: Record<string, number> | null;
  quantity: number; quantity_source: string | null; drawing_ref: string | null; price_item_id: string | null; unit_price: number | null; amount: number; note: string | null;
  defParams: Param[];
};
export type PriceOpt = { id: string; name: string; unit: string; unit_price: number; source: string };

function Hidden({ v }: { v: Record<string, string> }) {
  return <>{Object.entries(v).map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}</>;
}

export function CreateBoqButton({ projectId, label = "Tạo bảng khối lượng" }: { projectId: string; label?: string }) {
  const [s, a, p] = useActionState<BState, FormData>(createBoq, {});
  return (
    <form action={a} className="flex items-center gap-2"><Hidden v={{ project_id: projectId }} />
      <button className="btn-primary" disabled={p}>{p ? "Đang tạo…" : label}</button>
      {s.error && <span role="alert" className="text-sm text-red-700">{s.error}</span>}
    </form>
  );
}

export function LineEditor({ projectId, line, prices, editable }: { projectId: string; line: Line; prices: PriceOpt[]; editable: boolean }) {
  const [s, a, pending] = useActionState<BState, FormData>(saveLine, {});
  const [open, setOpen] = useState(false);
  const [params, setParams] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(line.params ?? {}).map(([k, v]) => [k, String(v)])));
  const [qty, setQty] = useState(String(line.quantity));
  const calc = useMemo(() => {
    if (!line.formula || !line.defParams.length) return null;
    const vars: Record<string, number> = {};
    for (const p of line.defParams) { const n = Number((params[p.key] ?? "").replace(",", ".")); if (params[p.key] && Number.isFinite(n)) vars[p.key] = n; }
    try { return { value: Math.round(evalFormula(line.formula, vars) * 1000) / 1000 }; } catch (e) { return { error: (e as Error).message }; }
  }, [params, line.formula, line.defParams]);
  const matching = prices.filter((p) => p.unit.toLowerCase() === line.unit.toLowerCase());
  const others = prices.filter((p) => p.unit.toLowerCase() !== line.unit.toLowerCase());
  const missing = line.quantity > 0 && line.unit_price === null;

  return (
    <>
      <tr className={`border-t border-stone-100 ${line.quantity > 0 ? "" : "text-stone-400"}`}>
        <td className="px-2 py-1 font-mono text-xs">{line.code}</td>
        <td className="px-2 py-1">{line.name}{line.quantity_source && <div className="text-xs text-stone-500">Nguồn KL: {line.quantity_source}{line.drawing_ref ? ` · ${line.drawing_ref}` : ""}</div>}</td>
        <td className="px-2 py-1">{line.unit}</td>
        <td className="px-2 py-1 text-right font-mono">{line.quantity > 0 ? line.quantity : "—"}</td>
        <td className={`px-2 py-1 text-right font-mono ${missing ? "text-red-700" : ""}`}>{line.unit_price !== null ? vnd(line.unit_price) : missing ? "thiếu giá" : "—"}</td>
        <td className="px-2 py-1 text-right font-mono">{line.amount ? vnd(line.amount) : "—"}</td>
        <td className="px-2 py-1">{editable && <button type="button" onClick={() => setOpen(!open)} className="text-xs text-blue-700 underline">{open ? "Đóng" : "Sửa"}</button>}</td>
      </tr>
      {open && (
        <tr><td colSpan={7} className="bg-stone-50 px-2 py-3">
          <form action={a} className="grid gap-2 sm:grid-cols-4">
            <Hidden v={{ project_id: projectId, line_id: line.id, params: JSON.stringify(Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v.replace(",", "."))]))) }} />
            {line.defParams.map((p) => (
              <label key={p.key} className="block text-xs">{p.label}{p.unit ? ` (${p.unit})` : ""}
                <input value={params[p.key] ?? ""} onChange={(e) => setParams({ ...params, [p.key]: e.target.value })} inputMode="decimal" className="input mt-1 py-1" /></label>
            ))}
            {calc && (
              <div className="text-xs sm:col-span-4">Công thức: <code>{line.formula}</code> = {"value" in calc ? <b>{calc.value}</b> : <span className="text-amber-800">{calc.error}</span>}
                {"value" in calc && <button type="button" onClick={() => setQty(String(calc.value))} className="ml-2 text-blue-700 underline">Dùng kết quả này</button>}
              </div>
            )}
            <label className="block text-xs">Khối lượng ({line.unit}) *<input name="quantity" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className="input mt-1 py-1" /></label>
            <label className="block text-xs sm:col-span-2">Nguồn khối lượng *<input name="quantity_source" defaultValue={line.quantity_source ?? ""} placeholder="Bản vẽ KT-03 rev B / số liệu khảo sát" className="input mt-1 py-1" /></label>
            <label className="block text-xs">Số hiệu bản vẽ<input name="drawing_ref" defaultValue={line.drawing_ref ?? ""} className="input mt-1 py-1" /></label>
            <label className="block text-xs sm:col-span-3">Đơn giá (từ thư viện, còn hiệu lực)
              <select name="price_item_id" defaultValue={line.price_item_id ?? ""} className="input mt-1 py-1">
                <option value="">— Chưa chọn —</option>
                {matching.length > 0 && <optgroup label={`Cùng đơn vị ${line.unit}`}>{matching.map((p) => <option key={p.id} value={p.id}>{p.name} · {vnd(p.unit_price)}/{p.unit} · {p.source}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Đơn vị khác (kiểm tra kỹ)">{others.map((p) => <option key={p.id} value={p.id}>{p.name} · {vnd(p.unit_price)}/{p.unit}</option>)}</optgroup>}
              </select></label>
            <label className="block text-xs">Ghi chú<input name="note" defaultValue={line.note ?? ""} className="input mt-1 py-1" /></label>
            <div className="flex items-center gap-2 sm:col-span-4">
              <button className="btn-primary py-1 text-sm" disabled={pending}>{pending ? "Đang lưu…" : "Lưu dòng"}</button>
              {s.error && <span role="alert" className="text-xs text-red-700">{s.error}</span>}
              {s.ok && <span className="text-xs text-green-800">Đã lưu</span>}
            </div>
          </form>
        </td></tr>
      )}
    </>
  );
}

export function QuoteForm({ projectId, boqId, defaultValidUntil }: { projectId: string; boqId: string; defaultValidUntil: string }) {
  const [s, a, p] = useActionState<BState, FormData>(createQuote, {});
  const fields: [string, string][] = [["overhead_pct", "Chi phí chung (%)"], ["management_pct", "Chi phí quản lý (%)"], ["contingency_pct", "Dự phòng (%)"], ["profit_pct", "Lợi nhuận (%)"], ["vat_pct", "VAT (%)"]];
  return (
    <form action={a} className="grid gap-3 sm:grid-cols-3"><Hidden v={{ project_id: projectId, boq_id: boqId }} />
      {fields.map(([n, l]) => <label key={n} className="block text-sm">{l} *<input name={n} required inputMode="decimal" className="input mt-1" /></label>)}
      <label className="block text-sm">Hiệu lực đến *<input name="valid_until" type="date" required defaultValue={defaultValidUntil} className="input mt-1" /></label>
      <p className="text-xs text-stone-500 sm:col-span-3">Hệ thống không có tỷ lệ mặc định: công ty tự nhập theo chính sách của mình cho từng dự án.</p>
      <div className="flex items-center gap-2 sm:col-span-3">
        <button className="btn-primary" disabled={p}>{p ? "Đang tạo…" : "Tạo báo giá"}</button>
        {s.error && <span role="alert" className="text-sm text-red-700">{s.error}</span>}
      </div>
    </form>
  );
}

export function SectionEditor({ projectId, id, title, body, editable }: { projectId: string; id: string; title: string; body: string; editable: boolean }) {
  const [s, a, p] = useActionState<BState, FormData>(saveSection, {});
  return (
    <form action={a} className="space-y-1"><Hidden v={{ project_id: projectId, section_id: id }} />
      <div className="text-sm font-medium">{title}</div>
      {editable ? <textarea name="body" defaultValue={body} rows={3} className="input text-sm" /> : <p className="whitespace-pre-wrap text-sm">{body}</p>}
      {editable && <div className="flex items-center gap-2"><button className="btn-secondary py-1 text-xs" disabled={p}>Lưu</button>
        {s.error && <span role="alert" className="text-xs text-red-700">{s.error}</span>}{s.ok && <span className="text-xs text-green-800">Đã lưu</span>}</div>}
    </form>
  );
}

export function SubmitQuote({ projectId, quoteId }: { projectId: string; quoteId: string }) {
  const [s, a, p] = useActionState<BState, FormData>(submitQuote, {});
  return (
    <form action={a} className="flex items-center gap-2"><Hidden v={{ project_id: projectId, quote_id: quoteId }} />
      <button className="btn-primary" disabled={p}>{p ? "Đang gửi…" : "Gửi duyệt báo giá"}</button>
      {s.error && <span role="alert" className="text-sm text-red-700">{s.error}</span>}
      {s.ok && <span className="text-sm text-green-800">Đã gửi duyệt.</span>}
    </form>
  );
}
