import { api, checked } from "./supabase";
import type { Activity } from "./activity";

export async function readInbox(account: string, start: number, signal: AbortSignal) {
  const notices: Activity[] = [];
  const size = 200;
  for (let offset = 0; ; offset += size) {
    const rows = checked(await api.from("cloud_notifications")
      .select("id,message,created_at,read_at")
      .eq("user_id", account).gte("created_at", new Date(start).toISOString())
      .order("created_at", { ascending: false }).order("id")
      .range(offset, offset + size - 1).abortSignal(signal));
    for (const row of rows) {
      notices.push({ id: row.id, text: row.message, read: !!row.read_at, createdAt: Date.parse(row.created_at) });
    }
    if (rows.length < size) return notices;
  }
}

export async function markInboxRead(account: string, ids: string[]) {
  const read_at = new Date().toISOString();
  for (let i = 0; i < ids.length; i += 100) {
    checked(await api.from("cloud_notifications").update({ read_at })
      .eq("user_id", account).in("id", ids.slice(i, i + 100)).is("read_at", null));
  }
}
