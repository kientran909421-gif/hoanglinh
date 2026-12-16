import { z } from "zod";

// Biến môi trường công khai (dùng được ở trình duyệt). Thiếu thì báo lỗi rõ ràng thay vì lỗi khó hiểu lúc chạy.
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL phải là URL của project Supabase"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20, "Thiếu NEXT_PUBLIC_SUPABASE_ANON_KEY"),
});

export function publicEnv() {
  const parsed = publicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      "Cấu hình môi trường chưa đủ: " + parsed.error.issues.map((i) => i.message).join("; ")
    );
  }
  return parsed.data;
}
