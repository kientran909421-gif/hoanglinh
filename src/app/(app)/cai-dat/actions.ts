"use server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { seedOrgDefaults } from "@/lib/defaults";

export type SeedState = { message?: string; error?: string };

export async function seedDefaults(): Promise<SeedState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "owner") return { error: "Chỉ chủ doanh nghiệp được khởi tạo mẫu." };
  try {
    const supabase = await createClient();
    const r = await seedOrgDefaults(supabase, user.orgId);
    console.info("[defaults] đã nạp mẫu", { orgId: user.orgId, ...r });
    revalidatePath("/cai-dat");
    return { message: `Đã thêm ${r.checklists} checklist (${r.checklistItems} mục) và ${r.workItems} công việc.` };
  } catch (e) {
    console.error("[defaults] lỗi nạp mẫu", e);
    return { error: "Không nạp được mẫu: " + (e as Error).message };
  }
}
