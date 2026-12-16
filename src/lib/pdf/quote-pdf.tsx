import "server-only";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { registerFonts } from "./fonts";
import { QUOTE_FORMULA, type quoteTotals } from "@/lib/quote";
import { vnd } from "@/lib/labels";

registerFonts();
const s = StyleSheet.create({
  page: { fontFamily: "BeVietnamPro", fontSize: 8.5, padding: 30, color: "#1c1917" },
  h1: { fontSize: 15, fontWeight: 700, textAlign: "center" },
  draft: { color: "#b91c1c", fontWeight: 700, textAlign: "center", marginVertical: 4 },
  meta: { marginVertical: 8, lineHeight: 1.4 },
  th: { flexDirection: "row", backgroundColor: "#e7e5e4", fontWeight: 700, paddingVertical: 3 },
  tr: { flexDirection: "row", borderBottom: "0.5pt solid #e7e5e4", paddingVertical: 2 },
  grp: { flexDirection: "row", backgroundColor: "#f5f5f4", fontWeight: 700, paddingVertical: 2 },
  c1: { width: "8%", paddingHorizontal: 2 }, c2: { width: "40%", paddingHorizontal: 2 }, c3: { width: "7%", paddingHorizontal: 2 },
  c4: { width: "11%", textAlign: "right", paddingHorizontal: 2 }, c5: { width: "15%", textAlign: "right", paddingHorizontal: 2 }, c6: { width: "19%", textAlign: "right", paddingHorizontal: 2 },
  sum: { flexDirection: "row", justifyContent: "space-between", width: 280, alignSelf: "flex-end", paddingVertical: 2 },
  h2: { fontSize: 10, fontWeight: 700, marginTop: 10, marginBottom: 3 },
  foot: { position: "absolute", bottom: 14, left: 30, right: 30, fontSize: 7, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
});

export type QuotePdfInput = {
  project: { code: string; name: string; site_address: string | null; customer: string };
  quote: { version: number; status: string; valid_until: string | null; pct: Record<string, number> };
  lines: { code: string; name: string; unit: string; quantity: number; unit_price: number | null; amount: number; group: string }[];
  totals: ReturnType<typeof quoteTotals>;
  sections: { title: string; body: string | null }[];
  title: string;
  basisNote: string | null;
};

export function QuotePdf(d: QuotePdfInput) {
  const approved = d.quote.status === "approved" || d.quote.status === "issued";
  const groups = [...new Set(d.lines.map((l) => l.group))];
  const rows: [string, number][] = [
    ["A. Chi phí trực tiếp", d.totals.direct], [`B. Chi phí chung (${d.quote.pct.overhead_pct}%)`, d.totals.overhead],
    [`C. Chi phí quản lý (${d.quote.pct.management_pct}%)`, d.totals.management], [`D. Dự phòng (${d.quote.pct.contingency_pct}%)`, d.totals.contingency],
    [`E. Lợi nhuận (${d.quote.pct.profit_pct}%)`, d.totals.profit], ["Giá trước thuế", d.totals.preVat], [`VAT (${d.quote.pct.vat_pct}%)`, d.totals.vat], ["TỔNG CỘNG", d.totals.total],
  ];
  return (
    <Document title={`Báo giá ${d.project.code}`}>
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>{d.title}</Text>
        {d.basisNote && <Text style={{ color: "#92400e", fontStyle: "italic", textAlign: "center", marginTop: 3 }}>{d.basisNote}</Text>}
        {!approved && <Text style={s.draft}>BẢN NHÁP – CHƯA DUYỆT, KHÔNG GỬI KHÁCH</Text>}
        <Text style={s.meta}>
          Công trình: {d.project.name} ({d.project.code}){"\n"}Địa điểm: {d.project.site_address ?? "—"}{"\n"}Chủ đầu tư: {d.project.customer}{"\n"}
          Phiên bản {d.quote.version} · Hiệu lực đến: {d.quote.valid_until ? new Date(d.quote.valid_until).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—"}
        </Text>
        <View style={s.th} fixed><Text style={s.c1}>Mã</Text><Text style={s.c2}>Hạng mục</Text><Text style={s.c3}>ĐVT</Text><Text style={s.c4}>Khối lượng</Text><Text style={s.c5}>Đơn giá</Text><Text style={s.c6}>Thành tiền</Text></View>
        {groups.map((g) => (
          <View key={g}>
            <View style={s.grp}><Text style={{ paddingHorizontal: 2 }}>{g}</Text></View>
            {d.lines.filter((l) => l.group === g).map((l) => (
              <View key={l.code} style={s.tr} wrap={false}>
                <Text style={s.c1}>{l.code}</Text><Text style={s.c2}>{l.name}</Text><Text style={s.c3}>{l.unit}</Text>
                <Text style={s.c4}>{l.quantity.toLocaleString("vi-VN")}</Text><Text style={s.c5}>{vnd(l.unit_price)}</Text><Text style={s.c6}>{vnd(l.amount)}</Text>
              </View>
            ))}
          </View>
        ))}
        <View style={{ marginTop: 8 }} wrap={false}>
          {rows.map(([l, v]) => <View key={l} style={s.sum}><Text style={l === "TỔNG CỘNG" ? { fontWeight: 700 } : {}}>{l}</Text><Text style={l === "TỔNG CỘNG" ? { fontWeight: 700 } : {}}>{vnd(v)} đ</Text></View>)}
          <Text style={{ marginTop: 4, fontSize: 7, color: "#57534e" }}>{QUOTE_FORMULA.join(" · ")}</Text>
        </View>
        {d.sections.map((sec) => <View key={sec.title} wrap={false}><Text style={s.h2}>{sec.title}</Text><Text>{sec.body ?? ""}</Text></View>)}
        <View style={s.foot} fixed><Text>{d.project.code} · Báo giá v{d.quote.version}{approved ? "" : " · NHÁP"}</Text><Text render={({ pageNumber, totalPages }) => `Trang ${pageNumber}/${totalPages}`} /></View>
      </Page>
    </Document>
  );
}
