"use client";
import { useActionState } from "react";
import { seedDefaults, type SeedState } from "./actions";

export function SeedButton() {
  const [state, action, pending] = useActionState<SeedState>(seedDefaults, {});
  return (
    <form action={action} className="space-y-2">
      <button className="btn-primary" disabled={pending}>
        {pending ? "Đang nạp…" : "Nạp mẫu mặc định"}
      </button>
      {state.message && <p className="text-sm text-green-800">{state.message}</p>}
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
