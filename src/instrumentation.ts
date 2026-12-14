/** Runs once when the OryxPOS server starts (Next.js instrumentation hook). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  // v1.6: sends queued WhatsApp/SMS messages and their retries every 30 seconds
  const { startMessageWorker } = await import("./server/services/messages");
  startMessageWorker();
}
