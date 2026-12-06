import { generatePrivateKey } from "viem/accounts";
import { AGENT_REGISTRY, registrationKey, registrationUri } from "../ens/erc8004";
import { CHAIN } from "../constants";
import { verifyAccounts } from "../ens/accounts";
import { resolveTexts } from "../ens/index";
import { nameToEmailLocal } from "../ens/names";
import { readLease, registrarOf, splitName } from "../ens/registrar";
import { type AgentRow, decryptKey, type Env, getAgent } from "../env";
import { client, gate } from "../gate";
import { parsePermission } from "../app-keys";
import { appSpend, walletStatus } from "../wallet";

export const ownAgent = async (env: Env, addr: string, name: string) => { const a = await getAgent(env, name); return a && a.owner_address.toLowerCase() === addr ? a : null; };

export async function agentView(env: Env, a: AgentRow) {
  const [records, live, conns, logs, msgs, accounts, wallet] = await Promise.all([
    resolveTexts(client(env), a.name, ["agent-status", "agent-context", "agent-endpoint[mcp]", "email", "agentflare-wallet"], env.UNIVERSAL_RESOLVER),
    gate(env, a),
    env.DB.prepare("SELECT connection_name, app, consent_tx, confirmed, created_at, permission FROM connections WHERE agent_name = ? ORDER BY created_at DESC").bind(a.name).all<any>(),
    env.DB.prepare("SELECT ts, connection_name, kind, tool, verdict, reason FROM logs WHERE agent_name = ? ORDER BY id DESC LIMIT 50").bind(a.name).all<any>(),
    env.DB.prepare("SELECT COUNT(*) n FROM messages WHERE agent_name = ? AND direction = 'in' AND read_at IS NULL").bind(a.name).first<{ n: number }>(),
    verifyAccounts(client(env), a.name, CHAIN, env.UNIVERSAL_RESOLVER).catch(() => []),
    walletStatus(env, a).catch(() => null),
  ]);
  const erc8004 = a.erc8004_id ? { id: a.erc8004_id, registry: AGENT_REGISTRY, linked: !!(await resolveTexts(client(env), a.name, [registrationKey(a.erc8004_id)], env.UNIVERSAL_RESOLVER).catch(() => ({} as Record<string, string | null>)))[registrationKey(a.erc8004_id)] } : null;
  const { label, parent } = splitName(a.name), reg = await registrarOf(client(env), parent, label);
  const lease = reg ? await readLease(client(env), reg, label).catch(() => null) : null;
  const connections = await Promise.all(conns.results.map(async ({ permission, ...c }) => {
    const [v, spend] = await Promise.all([gate(env, a, c.connection_name), permission ? appSpend(env, c.connection_name, parsePermission(permission)).catch(() => null) : null]);
    return { ...c, scopes: v.ok ? v.scopes : [], status: v.ok ? "active" : v.error, spend };
  }));
  return {
    name: a.name, owner: a.owner_address, resolver: a.resolver_address, agent_key: a.agent_key_address,
    mcp_url: `https://${a.hostname}/mcp`, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`,
    live: live.ok, records, connections, logs: logs.results, unread: msgs?.n ?? 0, accounts, lease: lease?.managed ? lease : null,
    wallet, erc8004, registration_uri: registrationUri(a.hostname), jaw_api_key: env.JAW_API_KEY,
  };
}

/** The agent key for a new agent: an agent re-created under the same name by its owner keeps its key, so its JAW permission and app links carry over. */
export async function agentKeyFor(env: Env, name: string, addr: string): Promise<`0x${string}`> {
  const prev = await env.DB.prepare("SELECT agent_key_enc FROM agents WHERE name = ? AND lower(owner_address) = ?").bind(name, addr).first<{ agent_key_enc: string }>();
  return prev ? ((await decryptKey(env, prev.agent_key_enc)) as `0x${string}`) : generatePrivateKey();
}
