"use client";
import { createStore, get, set, del, keys } from "idb-keyval";
import type { SupabaseClient } from "@supabase/supabase-js";

// Hàng đợi ghi khi mất mạng ở công trường. Mỗi thao tác mang id tạo sẵn ở máy,
// nên gửi lại nhiều lần không tạo bản trùng (insert bỏ qua nếu đã có).
export type QueuedOp =
  | { kind: "insert"; table: "facts" | "documents" | "document_versions" | "site_markers"; row: Record<string, unknown>; conflict: string }
  | { kind: "upload"; path: string; blob: Blob; contentType: string };

type Entry = { seq: number; op: QueuedOp; tries: number; lastError?: string };

const store = typeof indexedDB !== "undefined" ? createStore("hoanglinh-offline", "ops") : undefined;
const key = (seq: number) => String(seq).padStart(15, "0");

export async function enqueue(op: QueuedOp) {
  if (!store) throw new Error("Trình duyệt không hỗ trợ lưu offline.");
  const seq = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  await set(key(seq), { seq, op, tries: 0 } satisfies Entry, store);
  notify();
}

export async function pendingCount() {
  return store ? (await keys(store)).length : 0;
}

export function isNetworkError(e: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return /failed to fetch|network|load failed|fetch failed/i.test(msg);
}

async function runOp(supabase: SupabaseClient, op: QueuedOp) {
  if (op.kind === "upload") {
    const { error } = await supabase.storage.from("project-files").upload(op.path, op.blob, { contentType: op.contentType, upsert: false });
    if (error && !/exists|duplicate/i.test(error.message)) throw error;
    return;
  }
  const { error } = await supabase.from(op.table).upsert(op.row, { onConflict: op.conflict, ignoreDuplicates: true });
  if (error) throw error;
}

// Chạy một thao tác ngay; nếu mất mạng thì đưa vào hàng đợi. Trả về true nếu đã ghi lên máy chủ.
export async function runOrQueue(supabase: SupabaseClient, op: QueuedOp): Promise<boolean> {
  if ((await pendingCount()) === 0 && navigator.onLine) {
    try { await runOp(supabase, op); return true; }
    catch (e) { if (!isNetworkError(e)) throw e; }
  }
  await enqueue(op);
  return false;
}

let flushing = false;
// Gửi lần lượt theo thứ tự; dừng ở thao tác lỗi đầu tiên để giữ đúng thứ tự (ảnh trước, bản ghi sau).
export async function flush(supabase: SupabaseClient): Promise<{ sent: number; left: number; error?: string }> {
  if (!store || flushing) return { sent: 0, left: await pendingCount() };
  flushing = true;
  let sent = 0; let error: string | undefined;
  try {
    for (const k of (await keys(store)).map(String).sort()) {
      const entry = await get<Entry>(k, store);
      if (!entry) continue;
      try { await runOp(supabase, entry.op); await del(k, store); sent++; }
      catch (e) {
        error = isNetworkError(e) ? undefined : (e as { message?: string }).message ?? "Lỗi đồng bộ";
        await set(k, { ...entry, tries: entry.tries + 1, lastError: error }, store);
        break;
      }
    }
  } finally { flushing = false; notify(); }
  return { sent, left: await pendingCount(), error };
}

const listeners = new Set<() => void>();
export function onQueueChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
function notify() { listeners.forEach((f) => f()); }
