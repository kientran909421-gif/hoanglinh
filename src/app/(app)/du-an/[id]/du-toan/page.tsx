import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayVN, vnd } from "@/lib/labels";
import { loadEstimate, GROUP_NAMES } from "@/lib/estimate";
import { quoteTotals, QUOTE_FORMULA } from "@/lib/quote";
import { CreateBoqButton, LineEditor, QuoteForm, SectionEditor, SubmitQuote, type PriceOpt } from "./client";

export const metadata = { title: "Dự toán và báo giá" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QSTATUS: Record<string, string> = { draft: "Nháp", for_review: "Chờ duyệt", approved: "Đã duyệt", issued: "Đã gửi khách", superseded: "Thay thế" };

function plusDays(n: number) {
  const d = new Date(`${todayVN()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default async function EstimatePage(props: PageProps<"/du-an/[id]/du-toan">) {
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("id, code, name").eq("id", id).maybeSingle();
  if (!project) notFound();
  const est = await loadEstimate(supabase, id);
  const today = todayVN();
  const { data: priceRows } = await supabase.from("price_items").select("id, name, unit, unit_price, source, valid_to")
    .or(`valid_to.is.null,valid_to.gte.${today}`).order("name");
  const prices: PriceOpt[] = (priceRows ?? []).map((p) => ({ ...p, unit_price: Number(p.unit_price) }));
  const boqEditable = can(user, "boq.edit") && est.boq?.status === "draft" && (!est.quote || est.quote.status === "draft");
  const groups = [...new Set(est.lines.map((l) => l.group_no))].sort((a, b) => a - b);
  const zeroPct = { overhead_pct: 0, management_pct: 0, contingency_pct: 0, profit_pct: 0, vat_pct: 0 };
  const totals = quoteTotals(est.lines, est.quote ?? zeroPct);
  const validUntil = plusDays(30);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/du-an/${id}`} className="text-sm text-stone-500">← {project.code} {project.name}</Link>
        <h1 className="text-2xl font-semibold">Bóc khối lượng, dự toán và báo giá</h1>
        <p className="text-sm text-stone-600">Khối lượng do QS nhập kèm nguồn (bản vẽ hoặc số liệu khảo sát); công thức chỉ hỗ trợ tính. Đơn giá chỉ lấy từ thư viện có nguồn. Dòng có khối lượng 0 không đưa vào báo giá.</p>
      </div>
      {!est.boq ? (
        can(user, "boq.edit") ? <CreateBoqButton projectId={id} /> : <p className="card">Chưa có bảng khối lượng.</p>
      ) : (
        <>
          {prices.length === 0 && <p className="card text-amber-900">Thư viện đơn giá đang trống. <Link href="/don-gia" className="underline">Nhập đơn giá</Link> trước khi gán giá cho hạng mục.</p>}
          <section className="card overflow-x-auto p-0">
            <div className="flex items-center justify-between px-3 pt-3">
              <h2 className="font-semibold">Bảng khối lượng v{est.boq.version}</h2>
              <span className="text-sm">{totals.activeCount} hạng mục · trực tiếp <b className="font-mono">{vnd(totals.direct)}</b> đ{totals.missingPrice > 0 && <span className="text-red-700"> · {totals.missingPrice} thiếu giá</span>}</span>
            </div>
            <table className="mt-2 w-full text-sm">
              <thead className="bg-stone-50 text-left text-stone-500">
                <tr><th className="px-2 py-1">Mã</th><th className="px-2 py-1">Hạng mục</th><th className="px-2 py-1">ĐVT</th><th className="px-2 py-1 text-right">KL</th><th className="px-2 py-1 text-right">Đơn giá</th><th className="px-2 py-1 text-right">Thành tiền</th><th /></tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g}>
                  <tr className="bg-stone-100"><td colSpan={7} className="px-2 py-1 text-xs font-semibold">{g}. {GROUP_NAMES[g]}</td></tr>
                  {est.lines.filter((l) => l.group_no === g).map((l) => <LineEditor key={l.id} projectId={id} line={l} prices={prices} editable={boqEditable} />)}
                </tbody>
              ))}
            </table>
          </section>

          <section className="card space-y-3">
            <h2 className="font-semibold">Báo giá</h2>
            {!est.quote ? (
              can(user, "quote.edit") ? <QuoteForm projectId={id} boqId={est.boq.id} defaultValidUntil={validUntil} /> : <p className="text-sm">Chưa có báo giá.</p>
            ) : (
              <>
                <p className="text-sm">Phiên bản {est.quote.version} · <b>{QSTATUS[est.quote.status] ?? est.quote.status}</b> · hiệu lực đến {est.quote.valid_until ? new Date(est.quote.valid_until).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—"}</p>
                <table className="w-full max-w-lg text-sm">
                  <tbody>
                    {([["A. Chi phí trực tiếp", totals.direct], [`B. Chi phí chung (${est.quote.overhead_pct}%)`, totals.overhead], [`C. Chi phí quản lý (${est.quote.management_pct}%)`, totals.management], [`D. Dự phòng (${est.quote.contingency_pct}%)`, totals.contingency], [`E. Lợi nhuận (${est.quote.profit_pct}%)`, totals.profit], ["Giá trước thuế", totals.preVat], [`VAT (${est.quote.vat_pct}%)`, totals.vat], ["TỔNG CỘNG", totals.total]] as [string, number][]).map(([l, v]) => (
                      <tr key={l} className="border-t border-stone-100"><td className="py-1">{l}</td><td className="py-1 text-right font-mono">{vnd(v)} đ</td></tr>
                    ))}
                  </tbody>
                </table>
                <details className="text-xs text-stone-600"><summary>Cách tính</summary><ul className="list-disc pl-5">{QUOTE_FORMULA.map((f) => <li key={f}>{f}</li>)}</ul></details>
                <div className="space-y-3">{est.sections.map((s) => <SectionEditor key={s.id} projectId={id} id={s.id} title={s.title} body={s.body ?? ""} editable={can(user, "quote.edit") && est.quote!.status === "draft"} />)}</div>
                <div className="flex flex-wrap items-center gap-2">
                  {can(user, "quote.edit") && est.quote.status === "draft" && <SubmitQuote projectId={id} quoteId={est.quote.id} />}
                  <a href={`/du-an/${id}/du-toan/xuat?f=xlsx`} className="btn-secondary">Xuất Excel</a>
                  <a href={`/du-an/${id}/du-toan/xuat?f=pdf`} target="_blank" className="btn-secondary">Xuất PDF</a>
                </div>
                {est.quote.status !== "approved" && <p className="text-xs text-stone-500">File xuất khi báo giá chưa được duyệt sẽ có dòng chữ &quot;BẢN NHÁP – CHƯA DUYỆT&quot;.</p>}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
