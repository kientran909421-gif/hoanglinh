"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export type ForgotState = { error?: string; sent?: boolean };

export async function requestReset(_p: ForgotState, fd: FormData): Promise<ForgotState> {
  const parsed = z.string().trim().email("Email không hợp lệ").safeParse(fd.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: `${origin}/auth/confirm` });
  if (error) console.warn("[auth] gửi email đặt lại thất bại", { code: error.code });
  // Luôn trả cùng một thông báo để không lộ email nào có tài khoản.
  return { sent: true };
}
