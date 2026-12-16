// Tính công thức khối lượng đơn giản (+ - * / ngoặc, số, tên tham số). Không dùng eval.
export function evalFormula(expr: string, vars: Record<string, number>): number {
  let i = 0;
  const s = expr.replace(/\s+/g, "");
  const peek = () => s[i];
  function num(): number {
    if (peek() === "(") { i++; const v = add(); if (s[i++] !== ")") throw new Error("Thiếu dấu )"); return v; }
    if (peek() === "-") { i++; return -num(); }
    const m = /^(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*)/i.exec(s.slice(i));
    if (!m) throw new Error(`Công thức lỗi tại vị trí ${i + 1}`);
    i += m[0].length;
    if (/^\d/.test(m[0])) return Number(m[0]);
    const v = vars[m[0]];
    if (v === undefined || !Number.isFinite(v)) throw new Error(`Thiếu tham số: ${m[0]}`);
    return v;
  }
  function mul(): number {
    let v = num();
    while (peek() === "*" || peek() === "/") {
      const op = s[i++]; const r = num();
      if (op === "/" && r === 0) throw new Error("Chia cho 0");
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function add(): number {
    let v = mul();
    while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = mul(); v = op === "+" ? v + r : v - r; }
    return v;
  }
  const v = add();
  if (i !== s.length) throw new Error(`Công thức lỗi tại vị trí ${i + 1}`);
  return v;
}
