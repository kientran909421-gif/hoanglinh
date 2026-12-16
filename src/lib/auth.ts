import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type CurrentUser = {
  id: string;
  email: string | null;
  fullName: string;
  role: string;
  roleName: string;
  orgId: string;
  permissions: Set<string>;
};

// Người dùng hiện tại + quyền (đọc từ bảng role_permissions, không hardcode).
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, full_name, role_code, org_id, active, roles(name_vi)")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (error) throw new Error("Không đọc được hồ sơ người dùng: " + error.message);
  if (!profile || !profile.active) return null;

  const { data: perms } = await supabase
    .from("role_permissions")
    .select("permission")
    .eq("role_code", profile.role_code);

  const roleRel = profile.roles as unknown as { name_vi: string } | null;
  return {
    id: profile.id,
    email: auth.user.email ?? null,
    fullName: profile.full_name,
    role: profile.role_code,
    roleName: roleRel?.name_vi ?? profile.role_code,
    orgId: profile.org_id,
    permissions: new Set((perms ?? []).map((p) => p.permission)),
  };
});

export function can(user: CurrentUser, perm: string) {
  return user.role === "owner" || user.permissions.has(perm);
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?reason=no-profile");
  return user;
}
