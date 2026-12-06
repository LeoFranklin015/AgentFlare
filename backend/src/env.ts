export interface Env {
  DB: D1Database;
  LIMEN_DOMAIN: string; MAIL_DOMAIN: string; CONSOLE_HOST: string; LEGACY_CONSOLE_HOST?: string; ASSETS: Fetcher; REOWN_PROJECT_ID?: string; SEPOLIA_RPC_URL: string; WALLET_RPC_URL: string; UNIVERSAL_RESOLVER: string;
  AGENT_KEY_ENC_KEY: string; TOKEN_PEPPER: string; RESEND_API_KEY: string; JAW_API_KEY: string;
  /** Keys app the console's JAW popup opens; JAW's default when unset. */
  JAW_KEYS_URL?: string;
  /** Pays gas for free agentflare.eth claims through the registrar's createAgentFor. */
  SPONSOR_KEY?: string;
  /** Cloudflare Browser Rendering, used by `shop_buy` to check out on a store's website. */
  BROWSER?: Fetcher;
  /** Pimlico bundler and paymaster for owner actions the console's JAW session key sends. */
  PIMLICO_API_KEY?: string;
}
export interface AgentRow { name: string; hostname: string; email_local: string; agent_key_address: `0x${string}`; agent_key_enc: string; owner_address: `0x${string}`; resolver_address: `0x${string}`; created_at: number }
export const now = () => Math.floor(Date.now() / 1000);
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", ...headers } });
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const randomToken = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const sha256b64u = async (s: string) => b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
export const hashToken = (env: Env, t: string) => sha256b64u(`${env.TOKEN_PEPPER}:${t}`);
export const getAgent = (env: Env, name: string) => env.DB.prepare("SELECT * FROM agents WHERE name = ?").bind(name).first<AgentRow>();
export const log = (env: Env, r: { agent_name?: string; connection_name?: string; kind: string; tool?: string; verdict: "ok" | "refused"; reason?: string }) =>
  env.DB.prepare("INSERT INTO logs (ts, agent_name, connection_name, kind, tool, verdict, reason) VALUES (?,?,?,?,?,?,?)")
    .bind(now(), r.agent_name ?? null, r.connection_name ?? null, r.kind, r.tool ?? null, r.verdict, r.reason ?? null).run();
export async function decryptKey(env: Env, enc: string) {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(env.AGENT_KEY_ENC_KEY), (c) => c.charCodeAt(0)), "AES-GCM", false, ["decrypt"]);
  const all = Uint8Array.from(atob(enc), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, key, all.slice(12)));
}
export async function encryptKey(env: Env, plaintext: string) {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(env.AGENT_KEY_ENC_KEY), (c) => c.charCodeAt(0)), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext)));
  const all = new Uint8Array(iv.length + ct.length); all.set(iv); all.set(ct, iv.length);
  return btoa(String.fromCharCode(...all));
}
