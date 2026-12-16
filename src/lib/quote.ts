// Cách tính báo giá – hiển thị đúng công thức này cho khách và trong file xuất.
export type QuotePct = { overhead_pct: number; management_pct: number; contingency_pct: number; profit_pct: number; vat_pct: number };
export type QuoteLine = { group_no: number; quantity: number; unit_price: number | null; amount: number };

export function quoteTotals(lines: QuoteLine[], p: QuotePct) {
  const active = lines.filter((l) => l.quantity > 0);
  const missingPrice = active.filter((l) => l.unit_price === null).length;
  const direct = active.reduce((a, l) => a + l.amount, 0);                 // A: chi phí trực tiếp
  const overhead = Math.round(direct * p.overhead_pct / 100);              // B = A × % chi phí chung
  const management = Math.round(direct * p.management_pct / 100);         // C = A × % quản lý
  const sub1 = direct + overhead + management;
  const contingency = Math.round(sub1 * p.contingency_pct / 100);          // D = (A+B+C) × % dự phòng
  const profit = Math.round((sub1 + contingency) * p.profit_pct / 100);    // E = (A+B+C+D) × % lợi nhuận
  const preVat = sub1 + contingency + profit;
  const vat = Math.round(preVat * p.vat_pct / 100);
  return { direct, overhead, management, contingency, profit, preVat, vat, total: preVat + vat, activeCount: active.length, missingPrice };
}

export const QUOTE_FORMULA = [
  "A = Chi phí trực tiếp (tổng thành tiền các hạng mục)",
  "B = A × % chi phí chung",
  "C = A × % chi phí quản lý",
  "D = (A + B + C) × % dự phòng",
  "E = (A + B + C + D) × % lợi nhuận",
  "Giá trước thuế = A + B + C + D + E; VAT = Giá trước thuế × % VAT",
];
