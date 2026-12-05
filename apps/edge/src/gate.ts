import { makeClient, readGate } from "../../../packages/ens/index";
import type { ToolError } from "../../../packages/shared/index";
import type { AgentRow, Env } from "./env";

let blockCache: { at: number; block: bigint } | null = null;
const gateCache = new Map<string, { live: boolean; scopes: string | null }>();

export const client = (env: Env) => makeClient(env.SEPOLIA_RPC_URL);
async function currentBlock(env: Env) {
  if (blockCache && Date.now() - blockCache.at < 3000) return blockCache.block;
  const block = await client(env).getBlockNumber({ cacheTime: 0 });
  blockCache = { at: Date.now(), block };
  if (gateCache.size > 500) gateCache.clear();
  return block;
}

export type Verdict = { ok: true; scopes: string[] } | { ok: false; error: ToolError; reason: string };

/** Spec 5.4 agent gate + connection gate, cached per (name, block). */
export async function gate(env: Env, agent: AgentRow, connectionName?: string): Promise<Verdict> {
  const block = await currentBlock(env);
  const key = `${agent.name}|${connectionName ?? ""}|${block}`;
  let g = gateCache.get(key);
  if (!g) {
    const r = await readGate(client(env), { urOverride: env.UNIVERSAL_RESOLVER, agentName: agent.name, resolver: agent.resolver_address, agentKey: agent.agent_key_address, connectionName, block });
    g = { live: r.resolverOnChain?.toLowerCase() === agent.resolver_address.toLowerCase() && r.agentKeyLive, scopes: r.scopes };
    gateCache.set(key, g);
  }
  if (!g.live) return { ok: false, error: "agent_revoked", reason: "agent key no longer holds ROLE_SET_TEXT on agent-status (or name no longer resolves to the agent resolver)" };
  if (!connectionName) return { ok: true, scopes: [] };
  const scopes = (g.scopes ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (scopes.length) {
    await env.DB.prepare("UPDATE connections SET confirmed = 1 WHERE connection_name = ? AND confirmed = 0").bind(connectionName).run();
    return { ok: true, scopes };
  }
  const c = await env.DB.prepare("SELECT consent_tx, confirmed FROM connections WHERE connection_name = ?").bind(connectionName).first<{ consent_tx: string | null; confirmed: number }>();
  if (c && !c.confirmed && c.consent_tx) {
    const rc = await client(env).getTransactionReceipt({ hash: c.consent_tx as `0x${string}` }).catch(() => null);
    if (!rc) return { ok: false, error: "connection_pending", reason: "consent transaction not yet confirmed" };
    if (rc.status !== "success") return { ok: false, error: "app_revoked", reason: "consent transaction reverted" };
    return { ok: false, error: "connection_pending", reason: "consent confirmed; records visible from the next block" };
  }
  return { ok: false, error: "app_revoked", reason: "agentflare-scopes is empty for this connection" };
}
