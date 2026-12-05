import { encodeFunctionData, namehash, verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildCreateTxs, buildResumeTxs } from "../../../packages/ens/create";
import { dnsEncode, findOwner, readGate, resolveTexts, resolverAbi } from "../../../packages/ens/index";
import { isValidLabel, nameToEmailLocal, nameToHost } from "../../../packages/ens/names";
import { SCOPES } from "../../../packages/shared/index";
import { type AgentRow, type Env, encryptKey, getAgent, hashToken, json, now, randomToken } from "./env";
import { client, gate } from "./gate";

const SESSION_TTL = 12 * 3600;
async function session(req: Request, env: Env): Promise<string | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const t = await env.DB.prepare("SELECT client_id FROM tokens WHERE token_hash = ? AND kind = 'session' AND expires_at > ?").bind(await hashToken(env, m[1]), now()).first<{ client_id: string }>();
  return t?.client_id ?? null; // client_id holds the owner address for console sessions
}
const ownAgent = async (env: Env, addr: string, name: string) => { const a = await getAgent(env, name); return a && a.owner_address.toLowerCase() === addr ? a : null; };

async function agentView(env: Env, a: AgentRow) {
  const [records, live, conns, logs, msgs] = await Promise.all([
    resolveTexts(client(env), a.name, ["agent-status", "agent-context", "agent-endpoint[mcp]", "email"], env.UNIVERSAL_RESOLVER),
    gate(env, a),
    env.DB.prepare("SELECT connection_name, app, consent_tx, confirmed, created_at FROM connections WHERE agent_name = ? ORDER BY created_at DESC").bind(a.name).all<any>(),
    env.DB.prepare("SELECT ts, connection_name, kind, tool, verdict, reason FROM logs WHERE agent_name = ? ORDER BY id DESC LIMIT 50").bind(a.name).all<any>(),
    env.DB.prepare("SELECT id, direction, from_addr, to_addr, subject, otp_code, received_at FROM messages WHERE agent_name = ? ORDER BY received_at DESC LIMIT 25").bind(a.name).all<any>(),
  ]);
  const connections = await Promise.all(conns.results.map(async (c) => {
    const v = await gate(env, a, c.connection_name);
    return { ...c, scopes: v.ok ? v.scopes : [], status: v.ok ? "active" : v.error };
  }));
  return {
    name: a.name, owner: a.owner_address, resolver: a.resolver_address, agent_key: a.agent_key_address,
    mcp_url: `https://${a.hostname}/mcp`, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`,
    live: live.ok, records, connections, logs: logs.results, messages: msgs.results,
  };
}

export async function api(req: Request, env: Env, path: string): Promise<Response> {
  if (path === "/api/session/nonce" && req.method === "POST") {
    const { address } = (await req.json().catch(() => ({}))) as any;
    if (!/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) return json({ error: "address required" }, 400);
    const host = new URL(req.url).host, nonce = randomToken(12);
    const message = `${host} wants you to sign in with your Ethereum account:\n${address.toLowerCase()}\n\nSign in to the Limen console.\n\nURI: https://${host}\nVersion: 1\nChain ID: 11155111\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
    await env.DB.prepare("INSERT INTO oauth_pending (id, agent_name, client_id, redirect_uri, code_challenge, scopes, address, message, expires_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(nonce, "", "console", "", "", "", address.toLowerCase(), message, now() + 600).run();
    return json({ nonce, message });
  }
  if (path === "/api/session/verify" && req.method === "POST") {
    const { nonce, signature } = (await req.json().catch(() => ({}))) as any;
    const p = await env.DB.prepare("SELECT * FROM oauth_pending WHERE id = ? AND client_id = 'console' AND expires_at > ?").bind(String(nonce ?? ""), now()).first<any>();
    if (!p) return json({ error: "expired" }, 400);
    await env.DB.prepare("DELETE FROM oauth_pending WHERE id = ?").bind(p.id).run();
    const good = await client(env).verifyMessage({ address: p.address, message: p.message, signature }).catch(() => verifyMessage({ address: p.address, message: p.message, signature }).catch(() => false));
    if (!good) return json({ error: "bad signature" }, 403);
    const token = randomToken(32);
    await env.DB.prepare("INSERT INTO tokens (token_hash, kind, client_id, connection_name, agent_name, expires_at) VALUES (?,?,?,?,?,?)").bind(await hashToken(env, token), "session", p.address, "", "", now() + SESSION_TTL).run();
    return json({ token, address: p.address, expires_in: SESSION_TTL });
  }
  const addr = await session(req, env);
  if (!addr) return json({ error: "sign in required" }, 401);
  if (path === "/api/agents" && req.method === "GET") {
    const r = await env.DB.prepare("SELECT name, hostname, created_at FROM agents WHERE lower(owner_address) = ? ORDER BY created_at DESC").bind(addr).all<any>();
    const agents = await Promise.all(r.results.map(async (x) => { const a = (await getAgent(env, x.name))!; const v = await gate(env, a); const n = await env.DB.prepare("SELECT COUNT(*) n FROM connections WHERE agent_name = ?").bind(a.name).first<{ n: number }>(); return { name: a.name, live: v.ok, connections: n?.n ?? 0, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`, mcp_url: `https://${a.hostname}/mcp` }; }));
    return json({ address: addr, agents });
  }
  if (path === "/api/agents/prepare" && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as any;
    const parent = String(b.parent ?? "").toLowerCase().trim(), label = String(b.label ?? "").toLowerCase().trim();
    if (!isValidLabel(label)) return json({ error: "label: lowercase a-z, 0-9 and single hyphens" }, 400);
    const name = `${label}.${parent}`;
    let host: string, local: string;
    try { host = nameToHost(name, env.LIMEN_DOMAIN); local = nameToEmailLocal(name); } catch (e: any) { return json({ error: e.message }, 400); }
    const pc = client(env);
    const parentOwner = await findOwner(pc, parent, env.UNIVERSAL_RESOLVER);
    if (parentOwner?.toLowerCase() !== addr) return json({ error: `${parent} is not owned by ${addr} in ENSv2` }, 403);
    const pend = await env.DB.prepare("SELECT * FROM agents_pending WHERE name = ? AND owner_address = ?").bind(name, addr).first<any>();
    if (pend) {
      const g = await readGate(pc, { urOverride: env.UNIVERSAL_RESOLVER, agentName: name, resolver: pend.resolver_address, agentKey: pend.agent_key_address, block: await pc.getBlockNumber() });
      const registered = g.resolverOnChain?.toLowerCase() === pend.resolver_address.toLowerCase();
      const deployed = ((await pc.getCode({ address: pend.resolver_address })) ?? "0x").length > 2;
      if (registered || deployed) {
        const txs = await buildResumeTxs(pc, { owner: addr as `0x${string}`, parent, label, agentKey: pend.agent_key_address, resolver: pend.resolver_address, registered, live: g.agentKeyLive });
        return json({ name, resolver: pend.resolver_address, agent_key: pend.agent_key_address, resume: true, txs: txs.map((t) => ({ ...t, from: addr })) });
      }
    }
    if (await findOwner(pc, name, env.UNIVERSAL_RESOLVER)) return json({ error: `${name} is already registered` }, 409);
    const pk = generatePrivateKey(), agentKey = privateKeyToAccount(pk).address;
    try {
      const r = await buildCreateTxs(pc, { owner: addr as `0x${string}`, parent, label, agentKey, mcpUrl: `https://${host}/mcp`, email: `${local}@${env.MAIL_DOMAIN}`, context: String(b.context ?? `Limen agent ${name}`).slice(0, 280) });
      await env.DB.prepare("INSERT OR REPLACE INTO agents_pending (name, owner_address, agent_key_address, agent_key_enc, resolver_address, created_at) VALUES (?,?,?,?,?,?)").bind(name, addr, agentKey, await encryptKey(env, pk), r.resolver, now()).run();
      return json({ name, resolver: r.resolver, agent_key: agentKey, txs: r.txs.map((t) => ({ ...t, from: addr })) });
    } catch (e: any) { return json({ error: `could not build transactions: ${e.shortMessage ?? e.message}` }, 400); }
  }
  if (path === "/api/agents/confirm" && req.method === "POST") {
    const { name } = (await req.json().catch(() => ({}))) as any;
    const p = await env.DB.prepare("SELECT * FROM agents_pending WHERE name = ? AND owner_address = ?").bind(String(name ?? ""), addr).first<any>();
    if (!p) return json({ error: "nothing pending for that name" }, 404);
    const pc = client(env);
    const g = await readGate(pc, { urOverride: env.UNIVERSAL_RESOLVER, agentName: p.name, resolver: p.resolver_address, agentKey: p.agent_key_address, block: await pc.getBlockNumber() });
    if (g.resolverOnChain?.toLowerCase() !== p.resolver_address.toLowerCase() || !g.agentKeyLive) return json({ error: "not visible on-chain yet", resolves: !!g.resolverOnChain, live: g.agentKeyLive }, 409);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO agents (name, hostname, email_local, agent_key_address, agent_key_enc, owner_address, resolver_address, created_at) VALUES (?,?,?,?,?,?,?,?)").bind(p.name, nameToHost(p.name, env.LIMEN_DOMAIN), nameToEmailLocal(p.name), p.agent_key_address, p.agent_key_enc, p.owner_address, p.resolver_address, now()),
      env.DB.prepare("DELETE FROM agents_pending WHERE name = ?").bind(p.name),
    ]);
    return json({ name: p.name, mcp_url: `https://${nameToHost(p.name, env.LIMEN_DOMAIN)}/mcp`, email: `${nameToEmailLocal(p.name)}@${env.MAIL_DOMAIN}` });
  }
  const m = /^\/api\/agents\/([a-z0-9.-]+\.eth)(\/tx)?$/.exec(path);
  if (m) {
    const a = await ownAgent(env, addr, m[1]);
    if (!a) return json({ error: "not your agent" }, 404);
    if (!m[2]) return json(await agentView(env, a));
    const b = (await req.json().catch(() => ({}))) as any;
    const conn = String(b.connection ?? "");
    let data: `0x${string}`;
    switch (b.action) {
      case "revoke_agent": case "restore_agent":
        data = encodeFunctionData({ abi: resolverAbi, functionName: "authorizeTextRoles", args: [dnsEncode(a.name), "agent-status", a.agent_key_address, b.action === "restore_agent"] }); break;
      case "revoke_app": case "restore_app":
        if (!conn.endsWith(`.${a.name}`)) return json({ error: "connection must be a child of the agent" }, 400);
        data = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [namehash(conn), "limen-scopes", b.action === "restore_app" ? SCOPES.join(",") : ""] }); break;
      default: return json({ error: "unknown action" }, 400);
    }
    return json({ tx: { from: addr, to: a.resolver_address, data } });
  }
  return json({ error: "not_found" }, 404);
}
