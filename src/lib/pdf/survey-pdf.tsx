import "server-only";
import { Document, Page, Text, View, Image, StyleSheet } from "@react-pdf/renderer";
import { SOURCE_LABEL, valueText, isVisible, type SurveyItem, type SurveyFact, type Gap } from "@/lib/survey";
import { registerFonts } from "./fonts";

registerFonts();

const s = StyleSheet.create({
  page: { fontFamily: "BeVietnamPro", fontSize: 9, padding: 32, color: "#1c1917" },
  h1: { fontSize: 15, fontWeight: 700, marginBottom: 2 },
  meta: { color: "#57534e", marginBottom: 10 },
  h2: { fontSize: 11, fontWeight: 700, marginTop: 12, marginBottom: 4, paddingBottom: 2, borderBottom: "1pt solid #d6d3d1" },
  row: { flexDirection: "row", borderBottom: "0.5pt solid #e7e5e4", paddingVertical: 3 },
  label: { width: "38%", paddingRight: 6 },
  value: { width: "40%", paddingRight: 6 },
  src: { width: "22%", color: "#57534e", fontSize: 8 },
  warn: { backgroundColor: "#fef3c7", padding: 6, marginBottom: 8 },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  photo: { width: 160, height: 120, objectFit: "cover" },
  caption: { fontSize: 7, color: "#57534e", width: 160 },
  foot: { position: "absolute", bottom: 16, left: 32, right: 32, fontSize: 7, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
  sketch: { position: "relative", width: 400, height: 300, border: "0.5pt solid #a8a29e", marginTop: 4 },
  dot: { position: "absolute", width: 12, height: 12, borderRadius: 6, backgroundColor: "#dc2626", color: "white", fontSize: 7, textAlign: "center", paddingTop: 1.5 },
});

export type PdfInput = {
  project: { code: string; name: string; site_address: string | null; building_type: string; customer: string };
  survey: { survey_date: string; surveyor: string; status: string };
  items: SurveyItem[]; facts: SurveyFact[]; gaps: Gap[];
  photos: { item_code: string | null; title: string; data: Buffer | null }[];
  sketch: Buffer | null;
  markers: { x: number; y: number; label: string; note: string | null }[];
  issues: { question: string; raised_by_ai: boolean }[];
  generatedBy: string;
};

export function SurveyPdf(d: PdfInput) {
  const facts = new Map(d.facts.map((f) => [f.item_code, f]));
  const values = new Map(d.facts.map((f) => [f.item_code, valueText(f.value)]));
  const groups = new Map<string, { name: string; items: SurveyItem[] }>();
  for (const it of d.items) {
    if (!isVisible(it, values)) continue;
    if (!groups.has(it.group_code)) groups.set(it.group_code, { name: it.group_name, items: [] });
    groups.get(it.group_code)!.items.push(it);
  }
  const now = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  return (
    <Document title={`Khảo sát ${d.project.code}`} author="Hoàng Linh">
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>BIÊN BẢN KHẢO SÁT HIỆN TRẠNG</Text>
        <Text style={s.meta}>
          {d.project.code} · {d.project.name} · {d.project.site_address ?? ""}{"\n"}
          Chủ đầu tư: {d.project.customer} · Ngày khảo sát: {new Date(d.survey.survey_date).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · Người khảo sát: {d.survey.surveyor}
        </Text>
        <View style={s.warn}>
          <Text>Số liệu ghi theo nguồn: đo/quan sát thực tế, khách cung cấp hoặc theo tài liệu; tất cả đang ở trạng thái CHƯA XÁC MINH cho tới khi người có thẩm quyền duyệt. Tài liệu này không thay thế báo cáo khảo sát địa chất hay hồ sơ đo đạc địa chính.</Text>
          {d.gaps.length > 0 && <Text style={{ marginTop: 4, fontWeight: 700 }}>Còn thiếu {d.gaps.length} mục: {d.gaps.map((g) => g.label + (g.kind === "photo" ? " (ảnh)" : "")).join("; ")}</Text>}
        </View>
        {[...groups.entries()].map(([code, g]) => (
          <View key={code}>
            <Text style={s.h2}>{code}. {g.name}</Text>
            {g.items.filter((it) => it.data_type !== "photo").map((it) => {
              const f = facts.get(it.code);
              return (
                <View key={it.code} style={s.row} wrap={false}>
                  <Text style={s.label}>{it.label}{it.required ? " *" : ""}</Text>
                  <Text style={s.value}>{f ? `${valueText(f.value)}${f.unit ? " " + f.unit : ""}${f.note ? `\n(${f.note})` : ""}` : "— chưa có —"}</Text>
                  <Text style={s.src}>{f ? SOURCE_LABEL[f.source] : ""}</Text>
                </View>
              );
            })}
          </View>
        ))}
        {d.issues.length > 0 && (
          <View>
            <Text style={s.h2}>Vấn đề cần kiểm tra lại</Text>
            {d.issues.map((q, i) => <Text key={i}>• {q.question}{q.raised_by_ai ? " (AI nêu)" : ""}</Text>)}
          </View>
        )}
        <View style={s.foot} fixed>
          <Text>Xuất lúc {now} bởi {d.generatedBy}</Text>
          <Text render={({ pageNumber, totalPages }) => `Trang ${pageNumber}/${totalPages}`} />
        </View>
      </Page>
      {(d.markers.length > 0 || d.photos.some((p) => p.data)) && (
        <Page size="A4" style={s.page}>
          {d.markers.length > 0 && (
            <View wrap={false}>
              <Text style={s.h2}>Sơ đồ hiện trạng (minh hoạ, không theo tỉ lệ)</Text>
              <View style={s.sketch}>
                {/* eslint-disable-next-line jsx-a11y/alt-text */}
                {d.sketch && <Image src={d.sketch} style={{ width: 400, height: 300, objectFit: "contain" }} />}
                {d.markers.map((m, i) => <Text key={i} style={[s.dot, { left: m.x * 400 - 6, top: m.y * 300 - 6 }]}>{i + 1}</Text>)}
              </View>
              {d.markers.map((m, i) => <Text key={i}>{i + 1}. {m.label}{m.note ? ` – ${m.note}` : ""}</Text>)}
            </View>
          )}
          <Text style={s.h2}>Ảnh hiện trạng</Text>
          <View style={s.photos}>
            {d.photos.filter((p) => p.data).map((p, i) => (
              <View key={i} wrap={false}>
                {/* eslint-disable-next-line jsx-a11y/alt-text */}
                <Image src={p.data!} style={s.photo} />
                <Text style={s.caption}>{p.title}</Text>
              </View>
            ))}
          </View>
          <View style={s.foot} fixed>
            <Text>{d.project.code} · Khảo sát {new Date(d.survey.survey_date).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</Text>
            <Text render={({ pageNumber, totalPages }) => `Trang ${pageNumber}/${totalPages}`} />
          </View>
        </Page>
      )}
    </Document>
  );
}
