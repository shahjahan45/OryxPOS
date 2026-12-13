export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    if (Array.isArray(this.details)) {
      for (const d of this.details as { path?: string; message?: string }[]) {
        if (d.path && d.message && !out[d.path]) out[d.path] = d.message;
      }
    }
    return out;
  }
}

export async function api<T = unknown>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "NETWORK", "You appear to be offline. Check the connection and try again.");
  }
  let json: { success?: boolean; data?: T; error?: { code: string; message: string; details?: unknown } } = {};
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok || json.success === false) {
    if (res.status === 401 && typeof window !== "undefined" && !url.includes("/auth/login")) {
      window.location.href = window.location.pathname.startsWith("/pos") ? "/cashier?expired=1" : "/login?expired=1";
    }
    throw new ApiError(res.status, json.error?.code ?? "ERROR", json.error?.message ?? `Request failed (${res.status})`, json.error?.details);
  }
  return json.data as T;
}
