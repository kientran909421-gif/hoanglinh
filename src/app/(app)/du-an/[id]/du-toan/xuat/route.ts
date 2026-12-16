import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { renderToBuffer } from "@react-pdf/renderer";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadEstimate, quoteStage, GROUP_NAMES, SKETCH_NOTE } from "@/lib/estimate";
import { quoteTotals, QUOTE_FORMULA } from "@/lib/quote";
import { QuotePdf } from "@/lib/pdf/quote-pdf";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, ctx: RouteContext<"/du-an/[id]/du-toan/xuat">) {
  const { id } = await ctx.params;
  const format = req.nextUrl.searchParams.get("f");
  if (!UUID.test(id) || (format !== "xlsx" && format !== "pdf")) return NextResponse.json({ error: "Không hợp lệ" }, { status: 400 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const supabase = await createClient();
  const { data: project } = await supabase.from("projects").select("code, name, site_address, customers(full_name)").eq("id", id).maybeSingle();
  if (!project) return NextResponse.json({ error: "Không tìm thấy dự án hoặc không có quyền" }, { status: 404 });
  const [est, stage] = await Promise.all([loadEstimate(supabase, id), quoteStage(supabase, id)]);
  const title = stage.sketchBased ? "BÁO GIÁ CHI TIẾT THEO PHƯƠNG ÁN PHÁC THẢO" : "BÁO GIÁ THIẾT KẾ – THI CÔNG";
  if (!est.quote) return NextResponse.json({ error: "Chưa có báo giá" }, { status: 404 });
  const q = est.quote;
  const totals = quoteTotals(est.lines, q);
  const lines = est.lines.filter((l) => l.quantity > 0).map((l) => ({ ...l, group: `${l.group_no}. ${GROUP_NAMES[l.group_no] ?? ""}` }));
  const customer = (project.customers as unknown as { full_name: string } | null)?.full_name ?? "—";
  const approved = q.status === "approved" || q.status === "issued";
  const fname = `bao-gia-${project.code}-v${q.version}${approved ? "" : "-nhap"}`;

  if (format === "pdf") {
    const buf = await renderToBuffer(QuotePdf({
      project: { code: project.code, name: project.name, site_address: project.site_address, customer },
      quote: { version: q.version, status: q.status, valid_until: q.valid_until, pct: q },
      lines, totals, sections: est.sections, title, basisNote: stage.sketchBased ? SKETCH_NOTE : null,
    }));
    return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${fname}.pdf"`, "Cache-Control": "private, no-store" } });
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = user.fullName;
  const ws = wb.addWorksheet("Báo giá", { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 9 }, { width: 48 }, { width: 9 }, { width: 12 }, { width: 15 }, { width: 18 }, { width: 34 }];
  ws.addRow([title]).font = { bold: true, size: 14 };
  if (stage.sketchBased) { const n = ws.addRow([SKETCH_NOTE]); n.font = { italic: true, color: { argb: "FF92400E" } }; }
  if (!approved) ws.addRow(["BẢN NHÁP – CHƯA DUYỆT, KHÔNG GỬI KHÁCH"]).font = { bold: true, color: { argb: "FFB91C1C" } };
  ws.addRow([`Công trình: ${project.name} (${project.code})`]);
  ws.addRow([`Địa điểm: ${project.site_address ?? "—"}`]);
  ws.addRow([`Chủ đầu tư: ${customer}`]);
  ws.addRow([`Phiên bản ${q.version} · Hiệu lực đến ${q.valid_until ?? "—"}`]);
  ws.addRow([]);
  const head = ws.addRow(["Mã", "Hạng mục", "ĐVT", "Khối lượng", "Đơn giá (đ)", "Thành tiền (đ)", "Nguồn khối lượng"]);
  head.font = { bold: true }; head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7E5E4" } }; });
  const first = ws.rowCount + 1;
  const amountCells: string[] = [];
  for (const g of [...new Set(lines.map((l) => l.group))]) {
    ws.addRow(["", g]).font = { bold: true };
    for (const l of lines.filter((x) => x.group === g)) {
      const r = ws.addRow([l.code, l.name, l.unit, l.quantity, l.unit_price ?? null, null, [l.quantity_source, l.drawing_ref].filter(Boolean).join(" · ")]);
      r.getCell(6).value = { formula: `ROUND(D${r.number}*E${r.number},0)`, result: l.amount };
      amountCells.push(`F${r.number}`);
    }
  }
  for (let r = first; r <= ws.rowCount; r++) { ws.getCell(`D${r}`).numFmt = "#,##0.###"; ws.getCell(`E${r}`).numFmt = "#,##0"; ws.getCell(`F${r}`).numFmt = "#,##0"; }
  ws.addRow([]);
  // Bảng tổng hợp dùng công thức Excel để người nhận kiểm tra được.
  const pctRow = (label: string, pct: number) => ws.addRow(["", label, "", "", pct / 100]);
  const a = ws.addRow(["", "A. Chi phí trực tiếp"]); a.getCell(6).value = { formula: amountCells.length ? `SUM(${amountCells.join(",")})` : "0", result: totals.direct };
  const b = pctRow("B. Chi phí chung", q.overhead_pct); b.getCell(6).value = { formula: `ROUND(F${a.number}*E${b.number},0)`, result: totals.overhead };
  const c = pctRow("C. Chi phí quản lý", q.management_pct); c.getCell(6).value = { formula: `ROUND(F${a.number}*E${c.number},0)`, result: totals.management };
  const d = pctRow("D. Dự phòng", q.contingency_pct); d.getCell(6).value = { formula: `ROUND((F${a.number}+F${b.number}+F${c.number})*E${d.number},0)`, result: totals.contingency };
  const e = pctRow("E. Lợi nhuận", q.profit_pct); e.getCell(6).value = { formula: `ROUND((F${a.number}+F${b.number}+F${c.number}+F${d.number})*E${e.number},0)`, result: totals.profit };
  const pre = ws.addRow(["", "Giá trước thuế"]); pre.getCell(6).value = { formula: `F${a.number}+F${b.number}+F${c.number}+F${d.number}+F${e.number}`, result: totals.preVat };
  const v = pctRow("VAT", q.vat_pct); v.getCell(6).value = { formula: `ROUND(F${pre.number}*E${v.number},0)`, result: totals.vat };
  const t = ws.addRow(["", "TỔNG CỘNG"]); t.getCell(6).value = { formula: `F${pre.number}+F${v.number}`, result: totals.total }; t.font = { bold: true };
  for (const r of [b, c, d, e, v]) r.getCell(5).numFmt = "0.00%";
  for (const r of [a, b, c, d, e, pre, v, t]) r.getCell(6).numFmt = "#,##0";
  ws.addRow([]);
  for (const f of QUOTE_FORMULA) ws.addRow(["", f]).font = { italic: true, size: 9 };
  for (const sec of est.sections) { ws.addRow([]); ws.addRow(["", sec.title]).font = { bold: true }; const r = ws.addRow(["", sec.body ?? ""]); r.getCell(2).alignment = { wrapText: true }; }
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${fname}.xlsx"`, "Cache-Control": "private, no-store" },
  });
}
