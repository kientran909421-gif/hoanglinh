import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropic, MODEL, costUsd, aiErrorMessage } from "./client";
import { surveyGaps, valueText, SOURCE_LABEL, type SurveyItem, type SurveyFact, type SurveyPhoto } from "@/lib/survey";

type Param = Anthropic.Beta.Messages.BetaMessageParam;

const SYSTEM = `Bạn là kỹ sư kiểm tra phiếu khảo sát hiện trạng nhà ở tại Bắc Ninh trước khi chuyển cho kiến trúc sư và kỹ sư kết cấu.
Nhiệm vụ: đọc số liệu đã nhập, tìm MÂU THUẪN, SỐ LIỆU BẤT THƯỜNG và RỦI RO cần khảo sát viên kiểm tra lại.
Ví dụ: diện tích đo lệch nhiều so với sổ đỏ; diện tích không khớp các cạnh đã đo; đất nở hậu/thóp hậu nhưng mặt tiền bằng mặt hậu; ao lấp/đất ruộng nhưng không đề xuất khoan địa chất; tường liền kề nứt/nghiêng; đường vào hẹp cho xe tải.
Quy tắc:
- Không tự điền, sửa hay ước tính số liệu. Không kết luận thay kỹ sư về kết cấu, PCCC, pháp lý.
- Với mỗi vấn đề, gọi raise_question một lần, câu hỏi cụ thể để khảo sát viên đo/chụp/hỏi lại.
- Không lặp lại các mục thiếu đã được hệ thống liệt kê, trừ khi việc thiếu đó gây rủi ro đặc biệt.
- Không lặp lại câu hỏi đã có trong danh sách câu hỏi đang mở.
- Cuối cùng trả lời ngắn bằng tiếng Việt: tóm tắt 1–3 câu về chất lượng phiếu.`;

const TOOLS: Anthropic.Beta.Messages.BetaTool[] = [{
  name: "raise_question",
  description: "Ghi một vấn đề cần khảo sát viên kiểm tra lại.",
  strict: true,
  input_schema: {
    type: "object", additionalProperties: false, required: ["item_code", "question"],
    properties: { item_code: { type: ["string", "null"] }, question: { type: "string" } },
  },
}];

export async function runSurveyCheck(o: { supabase: SupabaseClient; projectId: string; surveyId: string; userId: string }): Promise<{ error?: string; summary?: string }> {
  const { supabase, projectId, surveyId, userId } = o;
  const started = Date.now();
  const { data: survey, error: e0 } = await supabase.from("surveys").select("template_id, projects(building_type)").eq("id", surveyId).single();
  if (e0) return { error: e0.message };
  const [items, facts, docs, issues] = await Promise.all([
    supabase.from("checklist_items").select("code, group_code, group_name, label, help, data_type, unit, options, required, requires_photo, condition, sort").eq("template_id", survey.template_id).order("sort"),
    supabase.from("current_facts").select("id, item_code, value, unit, source, verify, note, created_at").eq("survey_id", surveyId),
    supabase.from("documents").select("id, item_code, title").eq("survey_id", surveyId).eq("kind", "photo"),
    supabase.from("open_issues").select("question").eq("project_id", projectId).eq("status", "open"),
  ]);
  for (const r of [items, facts, docs, issues]) if (r.error) return { error: r.error.message };
  const its = (items.data ?? []) as SurveyItem[];
  const fs = (facts.data ?? []) as SurveyFact[];
  if (fs.length < 3) return { error: "Phiếu còn quá ít dữ liệu để kiểm tra." };
  const photos = (docs.data ?? []).map((d) => ({ ...d, storage_path: "" })) as SurveyPhoto[];
  const label = new Map(its.map((i) => [i.code, i]));
  const gaps = surveyGaps(its, fs, photos);
  const photoCount = new Map<string, number>();
  for (const p of photos) if (p.item_code) photoCount.set(p.item_code, (photoCount.get(p.item_code) ?? 0) + 1);

  const dataLines = fs.map((f) => {
    const it = label.get(f.item_code);
    return `- ${f.item_code} | ${it?.label ?? ""}: ${valueText(f.value)}${f.unit ? " " + f.unit : ""} [${SOURCE_LABEL[f.source]}]${f.note ? ` (ghi chú: ${f.note})` : ""}${photoCount.get(f.item_code) ? ` [${photoCount.get(f.item_code)} ảnh]` : ""}`;
  });
  const bt = (survey.projects as unknown as { building_type: string } | null)?.building_type ?? "";
  const userText = `Loại công trình: ${bt}\n\nSỐ LIỆU ĐÃ NHẬP:\n${dataLines.join("\n")}\n\nHỆ THỐNG ĐÃ BÁO THIẾU:\n${gaps.map((g) => `- ${g.code} ${g.label}${g.kind === "photo" ? " (ảnh)" : ""}`).join("\n") || "không"}\n\nCÂU HỎI ĐANG MỞ:\n${(issues.data ?? []).map((q) => "- " + q.question).join("\n") || "không"}`;

  const messages: Param[] = [{ role: "user", content: userText }];
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const raised: string[] = [];
  let summary = "";
  let error: string | undefined;
  try {
    for (let step = 0; step < 4; step++) {
      const res = await anthropic().beta.messages.create({
        model: MODEL, max_tokens: 6000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "high" }, system: SYSTEM, tools: TOOLS, messages,
      });
      usage.input_tokens += res.usage.input_tokens; usage.output_tokens += res.usage.output_tokens;
      usage.cache_read_input_tokens += res.usage.cache_read_input_tokens ?? 0;
      usage.cache_creation_input_tokens += res.usage.cache_creation_input_tokens ?? 0;
      messages.push({ role: "assistant", content: res.content } as unknown as Param);
      summary = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n") || summary;
      if (res.stop_reason === "refusal") { error = "AI từ chối xử lý nội dung này."; break; }
      if (res.stop_reason !== "tool_use") break;
      const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        const inp = b.input as { item_code: string | null; question: string };
        const { error: ie } = await supabase.from("open_issues").insert({
          project_id: projectId, item_code: inp.item_code && label.has(inp.item_code) ? inp.item_code : null,
          question: inp.question, raised_by_ai: true, raised_by: userId,
        });
        if (!ie) raised.push(inp.question);
        results.push({ type: "tool_result", tool_use_id: b.id, content: ie ? "Lỗi lưu: " + ie.message : "Đã ghi.", is_error: Boolean(ie) });
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    console.error("[survey-check] lỗi gọi AI", e);
    error = aiErrorMessage(e);
  }
  await supabase.from("ai_runs").insert({
    project_id: projectId, agent: "survey_check", model: MODEL, input: { survey_id: surveyId, facts: fs.length },
    output: { summary, raised }, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens,
    cache_read_tokens: usage.cache_read_input_tokens, cost_usd: costUsd(usage), duration_ms: Date.now() - started,
    error: error ?? null, created_by: userId,
  });
  if (error) return { error };
  return { summary: `${summary.trim()}\n\nAI đã ghi ${raised.length} câu hỏi cần kiểm tra lại.` };
}
