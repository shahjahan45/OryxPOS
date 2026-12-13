"use client";
import type { QueuedSale } from "./types";

const KEY = "pos.queue.v1";
export function readQueue(): QueuedSale[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
}
export function writeQueue(q: QueuedSale[]) {
  localStorage.setItem(KEY, JSON.stringify(q));
  window.dispatchEvent(new Event("pos-queue"));
}
export function enqueue(item: QueuedSale) {
  const q = readQueue();
  if (!q.some((x) => x.client_uuid === item.client_uuid)) q.push(item);
  writeQueue(q);
}
export function deviceId() {
  let id = localStorage.getItem("pos.device");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("pos.device", id); }
  return id;
}

let syncing = false;
/** Sends queued offline sales in order. Items are removed only after the server acknowledges them. */
export async function syncQueue(): Promise<{ synced: number; failed: number }> {
  if (syncing || !navigator.onLine) return { synced: 0, failed: 0 };
  const pending = readQueue().filter((q) => !q.failed);
  if (!pending.length) return { synced: 0, failed: 0 };
  syncing = true;
  try {
    const res = await fetch("/api/v1/sync/push", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ device_id: deviceId(), items: pending.map((p) => p.payload) }),
    });
    if (!res.ok) return { synced: 0, failed: 0 };
    const json = await res.json();
    const results: { client_uuid: string; ok: boolean; permanent?: boolean; error?: string }[] = json.data.results;
    const q = readQueue();
    let synced = 0, failed = 0;
    const next = q.filter((item) => {
      const r = results.find((x) => x.client_uuid === item.client_uuid);
      if (!r) return true;
      if (r.ok) { synced++; return false; }
      item.attempts++;
      item.last_error = r.error;
      if (r.permanent) { item.failed = true; failed++; }
      return true;
    });
    writeQueue(next);
    return { synced, failed };
  } catch {
    return { synced: 0, failed: 0 };
  } finally {
    syncing = false;
  }
}
