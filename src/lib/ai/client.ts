import "server-only";
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";
// Giá công bố (USD / 1 triệu token) dùng để ghi chi phí ước tính vào ai_runs.
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };

export function aiConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;
export function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Chưa cấu hình ANTHROPIC_API_KEY trên máy chủ.");
  client ??= new Anthropic();
  return client;
}

export type UsageLike = {
  input_tokens: number; output_tokens: number;
  cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null;
};

export function costUsd(u: UsageLike) {
  return (
    (u.input_tokens * PRICE.input +
      u.output_tokens * PRICE.output +
      (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite) / 1_000_000
  );
}

export function aiErrorMessage(e: unknown) {
  if (e instanceof Anthropic.AuthenticationError) return "Khóa API Claude không hợp lệ.";
  if (e instanceof Anthropic.RateLimitError) return "AI đang quá tải, thử lại sau ít phút.";
  if (e instanceof Anthropic.APIError) return `Lỗi dịch vụ AI (${e.status ?? "mạng"}).`;
  if (e instanceof Error) return e.message;
  return "Lỗi không xác định khi gọi AI.";
}
