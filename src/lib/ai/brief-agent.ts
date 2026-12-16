import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropic, MODEL, costUsd, aiErrorMessage } from "./client";
import { SOURCE_LABEL, valueText } from "@/lib/survey";

const SYSTEM = `Bạn là kiến trúc sư chủ trì của công ty thiết kế – thi công nhà ở tại Bắc Ninh. Soạn NHIỆM VỤ THIẾT KẾ (design brief) bằng tiếng Việt từ dữ liệu được cung cấp.
Quy tắc bắt buộc:
- Chỉ dùng dữ liệu có trong đầu vào. Không tự thêm kích thước, diện tích, số tầng, ngân sách hay vật liệu không có trong dữ liệu.
- Ghi nguồn sau mỗi số liệu quan trọng, ví dụ "(khách cung cấp)", "(đo thực tế)", "(theo tài liệu)".
- Chỗ thiếu dữ liệu: ghi "[CẦN XÁC NHẬN: ...]" để KTS hỏi lại.
- Có thể nêu GỢI Ý phương án, nhưng ghi rõ là "Gợi ý (cần KTS quyết định)". Không kết luận về kết cấu, PCCC, pháp lý; chỉ liệt kê điểm cần kỹ sư/KTS kiểm tra theo TCVN/QCVN hiện hành.
Cấu trúc:
1. Thông tin chung (chủ đầu tư, địa điểm, loại công trình)
2. Hiện trạng khu đất (kích thước, hướng, hạ tầng, liền kề, địa chất)
3. Yêu cầu công năng (số tầng, phòng, không gian đặc biệt, thói quen sinh hoạt)
4. Phong cách, vật liệu, ngân sách, tiến độ mong muốn
5. Ràng buộc pháp lý – quy hoạch cần kiểm tra
6. Rủi ro và điểm cần kỹ sư kết cấu/MEP lưu ý
7. Danh sách [CẦN XÁC NHẬN]`;

export async function runBriefAgent(o: { supabase: SupabaseClient; projectId: string; userId: string }): Promise<{ error?: string; briefId?: string }> {
  const { supabase, projectId, userId } = o;
  const started = Date.now();
  const [proj, facts, items, last] = await Promise.all([
    supabase.from("projects").select("code, name, site_address, building_type, customers(full_name)").eq("id", projectId).single(),
    supabase.from("current_facts").select("id, item_code, value, unit, source, survey_id, requirement_id").eq("project_id", projectId),
    supabase.from("checklist_items").select("code, label"),
    supabase.from("design_briefs").select("version").eq("project_id", projectId).order("version", { ascending: false }).limit(1).maybeSingle(),
  ]);
  for (const r of [proj, facts, items, last]) if (r.error) return { error: r.error.message };
  const label = new Map((items.data ?? []).map((i) => [i.code, i.label]));
  // AI đề xuất chưa được nhân viên xác nhận thì không đưa vào nhiệm vụ thiết kế.
  const usable = (facts.data ?? []).filter((f) => f.source !== "ai_de_xuat");
  if (usable.length < 5) return { error: "Chưa đủ dữ liệu đã xác nhận (nhu cầu + khảo sát) để soạn nhiệm vụ thiết kế." };
  const fmt = (f: (typeof usable)[number]) => `- ${label.get(f.item_code) ?? f.item_code}: ${valueText(f.value)}${f.unit ? " " + f.unit : ""} (${SOURCE_LABEL[f.source]})`;
  const p = proj.data!;
  const input = `Dự án ${p.code} – ${p.name}\nĐịa điểm: ${p.site_address ?? "chưa có"}\nLoại: ${p.building_type}\nChủ đầu tư: ${(p.customers as unknown as { full_name: string } | null)?.full_name ?? "—"}\n\nNHU CẦU KHÁCH HÀNG:\n${usable.filter((f) => f.requirement_id).map(fmt).join("\n") || "chưa có"}\n\nKHẢO SÁT HIỆN TRẠNG:\n${usable.filter((f) => f.survey_id).map(fmt).join("\n") || "chưa có"}`;

  let text = ""; let error: string | undefined;
  let usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  try {
    const res = await anthropic().beta.messages.stream({
      model: MODEL, max_tokens: 12000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "high" }, system: SYSTEM, messages: [{ role: "user", content: input }],
    }).finalMessage();
    usage = { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens, cache_read_input_tokens: res.usage.cache_read_input_tokens ?? 0, cache_creation_input_tokens: res.usage.cache_creation_input_tokens ?? 0 };
    if (res.stop_reason === "refusal") error = "AI từ chối xử lý nội dung này.";
    else text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n").trim();
    if (!error && res.stop_reason === "max_tokens") error = "Bản nháp bị cắt do quá dài, hãy thử lại.";
  } catch (e) { console.error("[brief-agent]", e); error = aiErrorMessage(e); }

  let briefId: string | undefined;
  if (!error && text) {
    const { data, error: e2 } = await supabase.from("design_briefs").insert({
      project_id: projectId, version: (last.data?.version ?? 0) + 1, created_by: userId,
      content: { text, generated_by: "ai", based_on_fact_ids: usable.map((f) => f.id) },
    }).select("id").single();
    if (e2) error = e2.message; else briefId = data.id;
  }
  await supabase.from("ai_runs").insert({
    project_id: projectId, agent: "brief", model: MODEL, input: { facts: usable.length }, output: { brief_id: briefId },
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cache_read_tokens: usage.cache_read_input_tokens,
    cost_usd: costUsd(usage), duration_ms: Date.now() - started, error: error ?? null, created_by: userId,
  });
  return { error, briefId };
}
