const TOKEN = "agentflare.token", ADDRESS = "agentflare.addr", KEYS = "agentflare.keys";

export class SessionExpired extends Error {}

export const session = {
  token: () => (typeof window === "undefined" ? null : sessionStorage.getItem(TOKEN)),
  address: () => (typeof window === "undefined" ? null : sessionStorage.getItem(ADDRESS)),
  /** Keys app the session was signed in with; "" is JAW's default. */
  keysUrl: () => (typeof window === "undefined" ? null : sessionStorage.getItem(KEYS) ?? ""),
  save(token: string, address: string, keysUrl: string) { sessionStorage.setItem(TOKEN, token); sessionStorage.setItem(ADDRESS, address); sessionStorage.setItem(KEYS, keysUrl); },
  clear() { sessionStorage.clear(); },
};

/** Calls the console API with the session token. A 401 clears the session and throws `SessionExpired`. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = session.token();
  const r = await fetch(path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { session.clear(); window.dispatchEvent(new Event("agentflare:signed-out")); throw new SessionExpired("Session expired, sign in again"); }
  if (!r.ok) throw new Error(j.error || "request failed");
  return j as T;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls until Agentflare sees a new agent live in ENS. */
export async function confirmAgent(name: string, tries: number, firstWait: number, wait: number) {
  for (let i = 0; ; i++) {
    await sleep(i ? wait : firstWait);
    try { return await api<{ name: string; mcp_url: string; email: string }>("/api/agents/confirm", { body: { name } }); }
    catch (e) { if (i >= tries) throw e; }
  }
}
