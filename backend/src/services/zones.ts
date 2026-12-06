import { DAY, SHARED_ZONE } from "../constants";
import { hasRootRoles, OPERATOR_ROLES, subregistryOf } from "../ens/delegate";
import { contract, findOwner, universalResolver } from "../ens/index";
import { nameToEmailLocal } from "../ens/names";
import { type Env, getAgent, now } from "../env";
import { parsePermission } from "../app-keys";
import { client, gate } from "../gate";
import { appSpend } from "../wallet";

export const parentOf = (name: string) => name.split(".").slice(1).join(".");
export const REVOKED_SCOPES_KEY = "agentflare-scopes-revoked";

/** Owner of `name`, its subregistry, and whether `addr` owns it or holds the operator roles on its subregistry. */
export async function nameAccess(env: Env, name: string, addr: string) {
  const pc = client(env);
  const [owner, sub] = await Promise.all([findOwner(pc, name, env.UNIVERSAL_RESOLVER), subregistryOf(pc, name)]);
  const owned = !!owner && owner.toLowerCase() === addr;
  const operator = !owned && !!sub && (await hasRootRoles(pc, sub, OPERATOR_ROLES.registrar, addr));
  return { owner, sub, owned, operator };
}

export async function listZones(env: Env, addr: string) {
  const [zs, ags, st] = await Promise.all([
    env.DB.prepare("SELECT name, added_at FROM zones WHERE owner_address = ?").bind(addr).all<any>(),
    env.DB.prepare("SELECT name, created_at FROM agents WHERE lower(owner_address) = ?").bind(addr).all<any>(),
    env.DB.prepare("SELECT l.agent_name, SUM(l.verdict = 'ok') ok, SUM(l.verdict = 'refused') refused FROM logs l JOIN agents a ON a.name = l.agent_name WHERE lower(a.owner_address) = ? AND l.ts > ? GROUP BY l.agent_name").bind(addr, now() - DAY).all<any>(),
  ]);
  type Named = { name: string; requests: number; refused: number };
  // `imported`: the account owns or operates the name itself; otherwise it only owns agents under it (e.g. a free agentflare.eth name).
  const map = new Map<string, Named & { added_at: number; agents: number; imported: boolean; names: Named[] }>();
  const get = (n: string, t: number) => map.get(n) ?? map.set(n, { name: n, added_at: t, agents: 0, requests: 0, refused: 0, imported: false, names: [] }).get(n)!;
  for (const x of zs.results) get(x.name, x.added_at).imported = true;
  for (const a of ags.results) { const zz = get(parentOf(a.name), a.created_at); zz.agents++; zz.added_at = Math.min(zz.added_at, a.created_at); zz.names.push({ name: a.name, requests: 0, refused: 0 }); }
  for (const r of st.results) {
    const zz = map.get(parentOf(r.agent_name)); if (!zz) continue;
    zz.requests += r.ok + r.refused; zz.refused += r.refused;
    const n = zz.names.find((x) => x.name === r.agent_name); if (n) { n.requests += r.ok + r.refused; n.refused += r.refused; }
  }
  const shared = get(SHARED_ZONE, 0);
  const all = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM agents WHERE name LIKE ?1) n, (SELECT COUNT(*) FROM logs WHERE agent_name LIKE ?1 AND ts > ?2) r").bind(`%.${SHARED_ZONE}`, now() - DAY).first<{ n: number; r: number }>();
  Object.assign(shared, { shared: true, all_agents: all?.n ?? 0, all_requests: all?.r ?? 0 });
  return [...map.values()].sort((a, b) => a.added_at - b.added_at) as (Named & { added_at: number; agents: number; imported: boolean; names: Named[]; shared?: boolean; all_agents?: number; all_requests?: number })[];
}
/** A name's agents, traffic, mail and apps. On the shared zone it covers every account's agents; mail stays the owner's own. */
export async function zoneView(env: Env, addr: string, zone: { name: string; added_at: number; shared?: boolean }) {
  const pc = client(env), like = `%.${zone.name}`, since = now() - DAY;
  const mine = "SELECT name FROM agents WHERE lower(owner_address) = ?1 AND name LIKE ?2";
  const owned = zone.shared ? "SELECT name FROM agents WHERE ?1 <> '' AND name LIKE ?2" : mine;
  const [ags, logs, hourly, tools, mail, conns, owner] = await Promise.all([
    env.DB.prepare(`SELECT name FROM agents WHERE name IN (${owned}) ORDER BY created_at`).bind(addr, like).all<any>(),
    env.DB.prepare(`SELECT ts, agent_name, connection_name, kind, tool, verdict, reason FROM logs WHERE agent_name IN (${owned}) ORDER BY id DESC LIMIT 200`).bind(addr, like).all<any>(),
    env.DB.prepare(`SELECT (ts / 3600) * 3600 h, SUM(verdict = 'ok') ok, SUM(verdict = 'refused') refused FROM logs WHERE agent_name IN (${owned}) AND ts > ?3 GROUP BY h ORDER BY h`).bind(addr, like, since).all<any>(),
    env.DB.prepare(`SELECT kind, COALESCE(tool, '') tool, SUM(verdict = 'ok') ok, SUM(verdict = 'refused') refused FROM logs WHERE agent_name IN (${owned}) AND ts > ?3 GROUP BY kind, tool ORDER BY ok + refused DESC`).bind(addr, like, since).all<any>(),
    env.DB.prepare(`SELECT id, agent_name, direction, from_addr, from_name, to_addr, subject, otp_code, read_at, received_at FROM messages WHERE agent_name IN (${mine}) ORDER BY received_at DESC LIMIT 50`).bind(addr, like).all<any>(),
    env.DB.prepare(`SELECT connection_name, agent_name, app, confirmed, created_at, permission FROM connections WHERE agent_name IN (${owned}) ORDER BY created_at DESC`).bind(addr, like).all<any>(),
    findOwner(pc, zone.name, env.UNIVERSAL_RESOLVER),
  ]);
  const agents = await Promise.all(ags.results.map(async (x) => {
    const a = (await getAgent(env, x.name))!; const v = await gate(env, a);
    const c = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM connections WHERE agent_name = ?1) n, (SELECT COUNT(*) FROM messages WHERE agent_name = ?1 AND direction = 'in' AND read_at IS NULL) u").bind(a.name).first<{ n: number; u: number }>();
    return { name: a.name, mine: a.owner_address.toLowerCase() === addr, live: v.ok, connections: c?.n ?? 0, unread: c?.u ?? 0, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`, mcp_url: `https://${a.hostname}/mcp`, hostname: a.hostname, resolver: a.resolver_address };
  }));
  const live = new Map(agents.map((a) => [a.name, a.live])), ours = new Set(agents.filter((a) => a.mine).map((a) => a.name));
  const connections = await Promise.all(conns.results.map(async ({ permission, ...c }) => {
    const m = ours.has(c.agent_name);
    const spend = permission ? await appSpend(env, c.connection_name, parsePermission(permission)).catch(() => null) : null;
    if (!live.get(c.agent_name)) return { ...c, mine: m, spend, scopes: [], status: "agent_revoked" };
    const v = await gate(env, (await getAgent(env, c.agent_name))!, c.connection_name);
    return { ...c, mine: m, spend, scopes: v.ok ? v.scopes : [], status: v.ok ? "active" : v.error };
  }));
  let subregistry: string | null = null, expiry = 0;
  if (zone.name.split(".").length === 2) {
    const eth = contract("ETHRegistry"), label = zone.name.split(".")[0];
    [subregistry, expiry] = await Promise.all([
      pc.readContract({ ...eth, functionName: "getSubregistry", args: [label] } as any).then(String).catch(() => null),
      pc.readContract({ ...eth, functionName: "findExpiry", args: [label] } as any).then(Number).catch(() => 0),
    ]);
  }
  return {
    name: zone.name, added_at: zone.added_at, owner, owned: owner?.toLowerCase() === addr || (!!subregistry && !/^0x0{40}$/i.test(subregistry) && await hasRootRoles(pc, subregistry, OPERATOR_ROLES.registrar, addr)), role: owner?.toLowerCase() === addr ? "owner" : zone.shared ? "viewer" : "operator", readonly: !!zone.shared && owner?.toLowerCase() !== addr, subregistry, expiry,
    universal_resolver: universalResolver(env.UNIVERSAL_RESOLVER).address, edge_domain: env.LIMEN_DOMAIN, mail_domain: env.MAIL_DOMAIN,
    agents, connections, logs: logs.results, hourly: hourly.results, tools: tools.results, mail: mail.results,
  };
}
