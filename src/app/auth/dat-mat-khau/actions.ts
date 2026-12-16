"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  password: z.string().min(10, "Mật khẩu tối thiểu 10 ký tự"),
  confirm: z.string(),
}).refine((d) => d.password === d.confirm, { message: "Hai mật khẩu không khớp", path: ["confirm"] });

export type PwState = { error?: string };

export async function setPassword(_p: PwState, fd: FormData): Promise<PwState> {
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "Link đã hết hạn. Hãy yêu cầu gửi lại email." };
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    console.warn("[auth] đặt mật khẩu thất bại", { code: error.code });
    return { error: error.code === "same_password" ? "Mật khẩu mới phải khác mật khẩu cũ." : "Không đặt được mật khẩu, hãy thử mật khẩu mạnh hơn." };
  }
  redirect("/");
}
