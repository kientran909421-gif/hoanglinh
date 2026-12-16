import "server-only";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropic, MODEL, costUsd, aiErrorMessage } from "./client";

type Beta = { role: "user" | "assistant"; content: Anthropic.Beta.Messages.BetaMessageContentParam };
type ChecklistItem = { code: string; group_name: string; label: string; data_type: string; unit: string | null; options: string[] | null; required: boolean };
type Fact = { id: string; item_code: string; value: unknown; unit: string | null; source: string; verify: string };

const MAX_STEPS = 6;

const SYSTEM_RULES = `Bạn là Customer Agent của một công ty thiết kế – thi công nhà ở tại Bắc Ninh (nhà phố, biệt thự, nhà vườn).
Người trò chuyện với bạn là NHÂN VIÊN kinh doanh, không phải khách. Nhân viên chép lại lời khách hoặc ghi chú cuộc gặp, bạn giúp họ khai thác đủ nhu cầu theo checklist.

Nguyên tắc bắt buộc:
- Chỉ ghi nhận điều khách THỰC SỰ đã nói trong nội dung nhân viên gửi. Không suy đoán, không tự điền số đo, diện tích, ngân sách, đơn giá hay khối lượng.
- Mọi thông tin bạn ghi bằng công cụ propose_facts chỉ là ĐỀ XUẤT; nhân viên sẽ xác nhận lại với khách. Kèm trích dẫn nguyên văn câu khách nói trong trường quote.
- Thông tin mơ hồ hoặc mâu thuẫn: không ghi, mà dùng raise_question để tạo câu hỏi cần làm rõ.
- Không tư vấn kết cấu, PCCC hay pháp lý như kết luận; nếu khách hỏi, ghi lại câu hỏi để kỹ sư phụ trách trả lời.
- Trả lời nhân viên bằng tiếng Việt, ngắn gọn: (1) đã ghi nhận gì, (2) 2–3 câu hỏi nên hỏi khách tiếp theo, ưu tiên mục bắt buộc còn thiếu, cách hỏi tự nhiên, dễ hiểu với khách.
- Chỉ dùng mã mục (item_code) có trong checklist dưới đây.
- Nhân viên có thể gửi ẢNH chụp ghi chú viết tay hoặc sổ tay buổi gặp khách. Đọc kỹ chữ trong ảnh và coi đó là lời khách. Chữ hoặc số nào đọc không chắc chắn thì KHÔNG ghi, mà dùng raise_question nêu rõ chỗ không đọc được để nhân viên kiểm tra lại. Trong trường quote, ghi "Ảnh ghi chú: …" kèm đoạn chữ đọc được.`;

const TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "propose_facts",
    description: "Ghi đề xuất thông tin khách đã nói, gắn với mục checklist. Nhân viên sẽ xác nhận sau. Không dùng cho suy đoán.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["items"],
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["item_code", "value", "unit", "quote"],
            properties: {
              item_code: { type: "string", description: "Mã mục trong checklist, ví dụ CN.so_tang" },
              value: { type: "string", description: "Giá trị khách nói, giữ đúng ý khách" },
              unit: { type: ["string", "null"], description: "Đơn vị nếu có (m, m2, tỷ đồng...)" },
              quote: { type: "string", description: "Trích nguyên văn câu khách nói làm căn cứ" },
            },
          },
        },
      },
    },
  },
  {
    name: "raise_question",
    description: "Tạo câu hỏi cần làm rõ với khách khi thông tin mơ hồ, mâu thuẫn, hoặc khách hỏi điều cần kỹ sư trả lời.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["item_code", "question"],
      properties: {
        item_code: { type: ["string", "null"] },
        question: { type: "string" },
      },
    },
  },
];

function systemPrompt(items: ChecklistItem[]) {
  const lines = items.map((i) =>
    `- ${i.code} | ${i.group_name} | ${i.label}${i.required ? " | BẮT BUỘC" : ""}${i.unit ? ` | đơn vị ${i.unit}` : ""}${i.options ? ` | lựa chọn: ${i.options.join(", ")}` : ""}`);
  return `${SYSTEM_RULES}\n\nCHECKLIST NHU CẦU:\n${lines.join("\n")}`;
}

export function factStatus(items: ChecklistItem[], facts: Fact[]) {
  const byCode = new Map<string, Fact[]>();
  for (const f of facts) byCode.set(f.item_code, [...(byCode.get(f.item_code) ?? []), f]);
  return items.map((i) => {
    const fs = byCode.get(i.code) ?? [];
    const confirmed = fs.find((f) => f.source !== "ai_de_xuat");
    const proposed = fs.filter((f) => f.source === "ai_de_xuat");
    return { item: i, confirmed, proposed, state: confirmed ? "confirmed" : proposed.length ? "proposed" : "missing" } as const;
  });
}

function stateNote(items: ChecklistItem[], facts: Fact[]) {
  const st = factStatus(items, facts);
  const fmt = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
  const confirmed = st.filter((s) => s.confirmed).map((s) => `${s.item.code}=${fmt(s.confirmed!.value)}`);
  const proposed = st.filter((s) => s.state === "proposed").map((s) => `${s.item.code}=${fmt(s.proposed[0].value)}`);
  const missingReq = st.filter((s) => s.state === "missing" && s.item.required).map((s) => s.item.code);
  return `[Trạng thái hồ sơ – hệ thống tự tính]\nĐã xác nhận: ${confirmed.join("; ") || "chưa có"}\nĐề xuất chờ xác nhận: ${proposed.join("; ") || "không"}\nBắt buộc còn thiếu: ${missingReq.join(", ") || "không"}`;
}

export async function loadCustomerContext(supabase: SupabaseClient, projectId: string, orgId: string) {
  const { data: tpl, error: e1 } = await supabase.from("checklist_templates")
    .select("id").eq("org_id", orgId).eq("kind", "requirement").eq("active", true)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!tpl) return null;
  const [items, facts, req] = await Promise.all([
    supabase.from("checklist_items").select("code, group_name, label, data_type, unit, options, required").eq("template_id", tpl.id).order("sort"),
    supabase.from("current_facts").select("id, item_code, value, unit, source, verify, note, created_at").eq("project_id", projectId).not("requirement_id", "is", null).order("created_at"),
    supabase.from("requirements").select("id").eq("project_id", projectId).order("version", { ascending: false }).limit(1).maybeSingle(),
  ]);
  for (const r of [items, facts, req]) if (r.error) throw new Error(r.error.message);
  return { templateId: tpl.id, items: (items.data ?? []) as ChecklistItem[], facts: (facts.data ?? []) as (Fact & { note: string | null; created_at: string })[], requirementId: req.data?.id as string | undefined };
}

export async function runCustomerAgent(opts: {
  supabase: SupabaseClient; projectId: string; orgId: string; userId: string; text: string; imagePaths?: string[];
}): Promise<{ error?: string }> {
  const { supabase, projectId, orgId, userId } = opts;
  const started = Date.now();
  const ctx = await loadCustomerContext(supabase, projectId, orgId);
  if (!ctx) return { error: "Chưa có checklist nhu cầu. Chủ doanh nghiệp vào Cài đặt → Nạp mẫu mặc định." };

  let requirementId: string = ctx.requirementId ?? "";
  if (!requirementId) {
    const { data, error } = await supabase.from("requirements")
      .insert({ project_id: projectId, template_id: ctx.templateId, created_by: userId }).select("id").single();
    if (error) return { error: error.message };
    requirementId = data.id;
  }

  const { data: hist, error: hErr } = await supabase.from("agent_messages")
    .select("role, content").eq("project_id", projectId).eq("agent", "customer").order("id");
  if (hErr) return { error: hErr.message };
  const messages: Beta[] = (hist ?? []).map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

  const validCodes = new Set(ctx.items.map((i) => i.code));
  const toSave: { role: "user" | "assistant"; content: unknown }[] = [];
  // Ảnh ghi chú: lấy từ kho file dự án (đã qua kiểm tra quyền), tải lên Files API để lịch sử chỉ giữ file_id.
  const imageBlocks: Anthropic.Beta.Messages.BetaImageBlockParam[] = [];
  for (const path of opts.imagePaths ?? []) {
    if (!path.startsWith(`${projectId}/ghi-chu-nhu-cau/`)) return { error: "Đường dẫn ảnh không hợp lệ." };
    const { data: blob, error: dErr } = await supabase.storage.from("project-files").download(path);
    if (dErr || !blob) return { error: "Không đọc được ảnh ghi chú đã tải lên." };
    try {
      const f = await anthropic().files.upload({ file: await toFile(Buffer.from(await blob.arrayBuffer()), path.split("/").pop(), { type: blob.type || "image/jpeg" }) });
      imageBlocks.push({ type: "image", source: { type: "file", file_id: f.id } });
    } catch (e) {
      console.error("[customer-agent] lỗi tải ảnh lên AI", e);
      return { error: aiErrorMessage(e) };
    }
  }
  const intro = imageBlocks.length ? `[${imageBlocks.length} ảnh ghi chú buổi gặp khách]\n` : "";
  const userTurn: Beta = { role: "user", content: [...imageBlocks, { type: "text", text: `${intro}${opts.text || "(Không có ghi chú gõ tay, chỉ có ảnh.)"}\n\n${stateNote(ctx.items, ctx.facts)}` }] };
  messages.push(userTurn); toSave.push(userTurn);

  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const toolLog: unknown[] = [];
  let error: string | undefined;
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await anthropic().beta.messages.create({
        model: MODEL,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: systemPrompt(ctx.items),
        tools: TOOLS,
        messages: messages as Anthropic.Beta.Messages.BetaMessageParam[],
      });
      usage.input_tokens += res.usage.input_tokens;
      usage.output_tokens += res.usage.output_tokens;
      usage.cache_read_input_tokens += res.usage.cache_read_input_tokens ?? 0;
      usage.cache_creation_input_tokens += res.usage.cache_creation_input_tokens ?? 0;
      const assistant: Beta = { role: "assistant", content: res.content as unknown as Beta["content"] };
      messages.push(assistant); toSave.push(assistant);

      if (res.stop_reason === "refusal") { error = "AI từ chối xử lý nội dung này."; break; }
      if (res.stop_reason !== "tool_use") break;

      const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        const out = await execTool(b.name, b.input, { supabase, projectId, requirementId, userId, validCodes });
        toolLog.push({ name: b.name, input: b.input, out });
        results.push({ type: "tool_result", tool_use_id: b.id, content: out.message, is_error: !out.ok });
      }
      const toolTurn: Beta = { role: "user", content: results };
      messages.push(toolTurn); toSave.push(toolTurn);
    }
  } catch (e) {
    console.error("[customer-agent] lỗi gọi AI", e);
    error = aiErrorMessage(e);
  }

  // Chỉ lưu lượt hội thoại khi kết thúc ở lượt của AI, để lịch sử luôn hợp lệ cho lần gọi sau.
  const last = toSave[toSave.length - 1];
  if (!error && last?.role === "assistant") {
    const { error: sErr } = await supabase.from("agent_messages").insert(
      toSave.map((m) => ({ project_id: projectId, agent: "customer", role: m.role, content: m.content, created_by: userId })));
    if (sErr) error = "Không lưu được hội thoại: " + sErr.message;
  }
  await supabase.from("ai_runs").insert({
    project_id: projectId, agent: "customer", model: MODEL,
    input: { text: opts.text, images: opts.imagePaths ?? [] }, tool_calls: toolLog,
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cache_read_tokens: usage.cache_read_input_tokens,
    cost_usd: costUsd(usage), duration_ms: Date.now() - started, error: error ?? null, created_by: userId,
  });
  return { error };
}

async function execTool(name: string, input: unknown, c: {
  supabase: SupabaseClient; projectId: string; requirementId: string; userId: string; validCodes: Set<string>;
}): Promise<{ ok: boolean; message: string }> {
  if (name === "propose_facts") {
    const items = (input as { items: { item_code: string; value: string; unit: string | null; quote: string }[] }).items ?? [];
    const bad = items.filter((i) => !c.validCodes.has(i.item_code)).map((i) => i.item_code);
    const good = items.filter((i) => c.validCodes.has(i.item_code) && i.value.trim());
    if (good.length) {
      const { error } = await c.supabase.from("facts").insert(good.map((i) => ({
        project_id: c.projectId, requirement_id: c.requirementId, item_code: i.item_code,
        value: i.value.trim(), unit: i.unit, source: "ai_de_xuat", verify: "chua_xac_minh",
        note: `Khách nói: "${i.quote}"`, created_by: c.userId,
      })));
      if (error) return { ok: false, message: "Lỗi lưu: " + error.message };
    }
    return { ok: bad.length === 0, message: `Đã ghi ${good.length} đề xuất chờ xác nhận.${bad.length ? ` Mã không có trong checklist: ${bad.join(", ")}` : ""}` };
  }
  if (name === "raise_question") {
    const { item_code, question } = input as { item_code: string | null; question: string };
    const { error } = await c.supabase.from("open_issues").insert({
      project_id: c.projectId, item_code: item_code && c.validCodes.has(item_code) ? item_code : null,
      question, raised_by_ai: true, raised_by: c.userId,
    });
    return error ? { ok: false, message: "Lỗi lưu: " + error.message } : { ok: true, message: "Đã tạo câu hỏi cần làm rõ." };
  }
  return { ok: false, message: `Công cụ không tồn tại: ${name}` };
}
