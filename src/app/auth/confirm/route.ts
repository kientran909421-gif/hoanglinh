import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

// Link trong email đặt lại mật khẩu (PKCE ?code=) hoặc mẫu email dùng token_hash trỏ về đây.
const ALLOWED: EmailOtpType[] = ["invite", "recovery", "email"];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const to = request.nextUrl.clone();
  to.search = "";

  // Luồng PKCE (đặt lại mật khẩu gửi từ app): ?code=...
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      to.pathname = "/auth/dat-mat-khau";
      return NextResponse.redirect(to);
    }
    console.warn("[auth] đổi mã đăng nhập thất bại", { code: error.code });
  } else if (tokenHash && type && ALLOWED.includes(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      to.pathname = type === "email" ? "/" : "/auth/dat-mat-khau";
      return NextResponse.redirect(to);
    }
    console.warn("[auth] xác thực link email thất bại", { type, code: error.code });
  }
  to.pathname = "/login";
  to.searchParams.set("reason", "link-expired");
  return NextResponse.redirect(to);
}
