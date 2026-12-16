"use client";
import { useActionState, useMemo, useState } from "react";
import { createBoq, saveLine, createQuote, saveSection, submitQuote, type BState, type CostPart } from "./actions";
import { evalFormula } from "@/lib/formula";
import { vnd } from "@/lib/labels";

export type Param = { key: string; label: string; unit?: string };
export type Line = {
  id: string; code: string; name: string; group_no: number; unit: string; formula: string | null; params: Record<string, number> | null;
  quantity: number; quantity_source: string | null; drawing_ref: string | null; price_item_id: string | null; unit_price: number | null; amount: number; note: string | null;
  cost_parts: CostPart[]; norm_source: string | null;
  defParams: Param[];
};
export type PriceOpt = { id: string; name: string; unit: string; unit_price: number; source: string; category: string };

export const KIND_LABEL: Record<CostPart["kind"], string> = { vl: "Vật liệu", nc: "Nhân công", may: "Máy" };
// Nhóm đơn giá trong thư viện gợi ý cho từng loại thành phần
const KIND_CATS: Record<CostPart["kind"], string[]> = { vl: ["vat_lieu", "thiet_bi", "van_chuyen", "khac"], nc: ["nhan_cong"], may: ["may_thi_cong"] };
type PartDraft = { kind: CostPart["kind"]; price_item_id: string; coef: string };

function PartsEditor({ parts, setParts, prices, lineUnit }: { parts: PartDraft[]; setParts: (p: PartDraft[]) => void; prices: PriceOpt[]; lineUnit: string }) {
  const byId = new Map(prices.map((p) => [p.id, p]));
  const num = (s: string) => Number(s.replace(",", "."));
  const sub = (k: CostPart["kind"]) => parts.filter((p) => p.kind === k).reduce((s, p) => s + (byId.get(p.price_item_id)?.unit_price ?? 0) * (num(p.coef) || 0), 0);
  const set = (i: number, patch: Partial<PartDraft>) => setParts(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <div className="space-y-2 sm:col-span-4">
      <p className="text-xs text-stone-600">Mỗi thành phần: chọn đơn giá trong thư viện và hệ số hao phí cho <b>1 {lineUnit}</b> (vd. nhân công 1,2 công/{lineUnit}; gạch 550 viên/{lineUnit}). Nhân công khác nhau theo hạng mục thì chọn đúng loại thợ/đơn giá cho hạng mục đó.</p>
      {parts.map((p, i) => {
        const opts = prices.filter((x) => KIND_CATS[p.kind].includes(x.category));
        const pi = byId.get(p.price_item_id);
        return (
          <div key={i} className="grid grid-cols-12 items-end gap-2">
            <label className="col-span-3 block text-xs sm:col-span-2">Loại
              <select value={p.kind} onChange={(e) => set(i, { kind: e.target.value as CostPart["kind"], price_item_id: "" })} className="input mt-1 py-1">
                {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
            <label className="col-span-9 block text-xs sm:col-span-6">Đơn giá thư viện
              <select value={p.price_item_id} onChange={(e) => set(i, { price_item_id: e.target.value })} className="input mt-1 py-1">
                <option value="">— Chọn —</option>
                {opts.map((x) => <option key={x.id} value={x.id}>{x.name} · {vnd(x.unit_price)}/{x.unit} · {x.source}</option>)}
              </select></label>
            <label className="col-span-5 block text-xs sm:col-span-2">Hao phí ({pi ? `${pi.unit}/${lineUnit}` : "hệ số"})
              <input value={p.coef} onChange={(e) => set(i, { coef: e.target.value })} inputMode="decimal" className="input mt-1 py-1" /></label>
            <div className="col-span-5 pb-1 text-right font-mono text-xs sm:col-span-1">{pi ? vnd(pi.unit_price * (num(p.coef) || 0)) : "—"}</div>
            <button type="button" onClick={() => setParts(parts.filter((_, j) => j !== i))} className="col-span-2 pb-1 text-xs text-red-700 underline sm:col-span-1">Xoá</button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {(["vl", "nc", "may"] as const).map((k) => <button key={k} type="button" onClick={() => setParts([...parts, { kind: k, price_item_id: "", coef: "1" }])} className="btn-secondary py-1 text-xs">+ {KIND_LABEL[k]}</button>)}
        {parts.length > 0 && <span>VL {vnd(sub("vl"))} · NC {vnd(sub("nc"))} · Máy {vnd(sub("may"))} · <b>Đơn giá {vnd(sub("vl") + sub("nc") + sub("may"))}/{lineUnit}</b></span>}
      </div>
    </div>
  );
}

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
  const [split, setSplit] = useState(line.cost_parts.length > 0);
  const [parts, setParts] = useState<PartDraft[]>(() => line.cost_parts.map((p) => ({ kind: p.kind, price_item_id: p.price_item_id, coef: String(p.coef) })));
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
        <td className="px-2 py-1">{line.name}{line.cost_parts.length > 0 && <div className="text-xs text-stone-500">{(["vl", "nc", "may"] as const).map((k) => { const v = line.cost_parts.filter((p) => p.kind === k).reduce((s, p) => s + p.coef * p.unit_price, 0); return v ? `${KIND_LABEL[k]} ${vnd(v)}` : null; }).filter(Boolean).join(" · ")}</div>}{line.quantity_source && <div className="text-xs text-stone-500">Nguồn KL: {line.quantity_source}{line.drawing_ref ? ` · ${line.drawing_ref}` : ""}</div>}</td>
        <td className="px-2 py-1">{line.unit}</td>
        <td className="px-2 py-1 text-right font-mono">{line.quantity > 0 ? line.quantity : "—"}</td>
        <td className={`px-2 py-1 text-right font-mono ${missing ? "text-red-700" : ""}`}>{line.unit_price !== null ? vnd(line.unit_price) : missing ? "thiếu giá" : "—"}</td>
        <td className="px-2 py-1 text-right font-mono">{line.amount ? vnd(line.amount) : "—"}</td>
        <td className="px-2 py-1">{editable && <button type="button" onClick={() => setOpen(!open)} className="text-xs text-blue-700 underline">{open ? "Đóng" : "Sửa"}</button>}</td>
      </tr>
      {open && (
        <tr><td colSpan={7} className="bg-stone-50 px-2 py-3">
          <form action={a} className="grid gap-2 sm:grid-cols-4">
            <Hidden v={{ project_id: projectId, line_id: line.id,
              parts: JSON.stringify(split ? parts.filter((p) => p.price_item_id).map((p) => ({ kind: p.kind, price_item_id: p.price_item_id, coef: Number(p.coef.replace(",", ".")) })) : []),
              params: JSON.stringify(Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v.replace(",", "."))]))) }} />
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
            <div className="flex gap-4 text-xs sm:col-span-4">
              <label className="flex items-center gap-1"><input type="radio" checked={!split} onChange={() => setSplit(false)} /> Đơn giá gộp</label>
              <label className="flex items-center gap-1"><input type="radio" checked={split} onChange={() => setSplit(true)} /> Tách Vật liệu / Nhân công / Máy</label>
            </div>
            {split ? (
              <>
                <PartsEditor parts={parts} setParts={setParts} prices={prices} lineUnit={line.unit} />
                <label className="block text-xs sm:col-span-3">Nguồn định mức hao phí (bắt buộc khi hệ số khác 1)
                  <input name="norm_source" defaultValue={line.norm_source ?? ""} placeholder="Định mức 12/2021/TT-BXD mã AE.22214 / định mức nội bộ" className="input mt-1 py-1" /></label>
                <input type="hidden" name="price_item_id" value="" />
              </>
            ) : (
            <label className="block text-xs sm:col-span-3">Đơn giá (từ thư viện, còn hiệu lực)
              <select name="price_item_id" defaultValue={line.price_item_id ?? ""} className="input mt-1 py-1">
                <option value="">— Chưa chọn —</option>
                {matching.length > 0 && <optgroup label={`Cùng đơn vị ${line.unit}`}>{matching.map((p) => <option key={p.id} value={p.id}>{p.name} · {vnd(p.unit_price)}/{p.unit} · {p.source}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Đơn vị khác (kiểm tra kỹ)">{others.map((p) => <option key={p.id} value={p.id}>{p.name} · {vnd(p.unit_price)}/{p.unit}</option>)}</optgroup>}
              </select></label>
            )}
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
