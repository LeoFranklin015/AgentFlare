import { createWalletClient, decodeAbiParameters, encodeFunctionData, getAddress, http, isErc6492Signature, namehash, parseErc6492Signature } from "viem";
import { sepolia } from "viem/chains";
import { createSiweMessage, generateSiweNonce } from "viem/siwe";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildCreateTxs, buildResumeTxs, grantStatusRole, revokeStatusRole } from "../../../packages/ens/create";
import { accountSetters, consentTypedData, verifyAccounts } from "../../../packages/ens/accounts";
import { LEGACY_SCOPES_KEY, SCOPES_KEY, contract, dnsEncode, findOwner, readGate, resolveTexts, resolverAbi, universalResolver } from "../../../packages/ens/index";
import { buildRegistrarCreateTx, readLease, registrarCall, registrarCreateParams, registrarFor, registrarOf, splitName } from "../../../packages/ens/registrar";
import { isValidLabel, nameToEmailLocal, nameToHost } from "../../../packages/ens/names";
import { SCOPES } from "../../../packages/shared/index";
import { type AgentRow, type Env, decryptKey, encryptKey, getAgent, hashToken, json, log, now, randomToken } from "./env";
import { SendError, sendAsAgent } from "./mail/outbound";
import { client, gate } from "./gate";
import { PERMISSIONS_MANAGER, bundler, managerAbi, sessionScope } from "./bundler";
import { WalletError, checkPermission, getWallet, verifySignature, walletStatus } from "./wallet";

const SESSION_TTL = 12 * 3600, CHAIN = 11155111, CONSENT_TTL = 90 * 86400;
async function session(req: Request, env: Env): Promise<string | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const t = await env.DB.prepare("SELECT client_id FROM tokens WHERE token_hash = ? AND kind = 'session' AND expires_at > ?").bind(await hashToken(env, m[1]), now()).first<{ client_id: string }>();
  return t?.client_id ?? null; // client_id holds the owner address for console sessions
}
const ownAgent = async (env: Env, addr: string, name: string) => { const a = await getAgent(env, name); return a && a.owner_address.toLowerCase() === addr ? a : null; };

async function agentView(env: Env, a: AgentRow) {
  const [records, live, conns, logs, msgs, accounts, wallet] = await Promise.all([
    resolveTexts(client(env), a.name, ["agent-status", "agent-context", "agent-endpoint[mcp]", "email", "agentflare-wallet"], env.UNIVERSAL_RESOLVER),
    gate(env, a),
    env.DB.prepare("SELECT connection_name, app, consent_tx, confirmed, created_at FROM connections WHERE agent_name = ? ORDER BY created_at DESC").bind(a.name).all<any>(),
    env.DB.prepare("SELECT ts, connection_name, kind, tool, verdict, reason FROM logs WHERE agent_name = ? ORDER BY id DESC LIMIT 50").bind(a.name).all<any>(),
    env.DB.prepare("SELECT COUNT(*) n FROM messages WHERE agent_name = ? AND direction = 'in' AND read_at IS NULL").bind(a.name).first<{ n: number }>(),
    verifyAccounts(client(env), a.name, CHAIN, env.UNIVERSAL_RESOLVER).catch(() => []),
    walletStatus(env, a).catch(() => null),
  ]);
  const { label, parent } = splitName(a.name), reg = await registrarOf(client(env), parent, label);
  const lease = reg ? await readLease(client(env), reg, label).catch(() => null) : null;
  const connections = await Promise.all(conns.results.map(async (c) => {
    const v = await gate(env, a, c.connection_name);
    return { ...c, scopes: v.ok ? v.scopes : [], status: v.ok ? "active" : v.error };
  }));
  return {
    name: a.name, owner: a.owner_address, resolver: a.resolver_address, agent_key: a.agent_key_address,
    mcp_url: `https://${a.hostname}/mcp`, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`,
    live: live.ok, records, connections, logs: logs.results, unread: msgs?.n ?? 0, accounts, lease: lease?.managed ? lease : null,
    wallet, jaw_api_key: env.JAW_API_KEY,
  };
}

const parentOf = (name: string) => name.split(".").slice(1).join(".");
const DAY = 86400;
// Root roles an imported name's owner delegates on its subregistry so another account can run agents under it.
const REVOKED_SCOPES_KEY = "agentflare-scopes-revoked";
const OPERATOR_ROLES = { registrar: 1n << 0n, renew: 1n << 16n };
const OPERATOR_BITMAP = OPERATOR_ROLES.registrar | OPERATOR_ROLES.renew;
const userRegistry = (address: string) => ({ address: address as `0x${string}`, abi: contract("UserRegistryImpl").abi });

async function subregistryOf(pc: ReturnType<typeof client>, name: string): Promise<string | null> {
  if (name.split(".").length !== 2) return null;
  const sub = String(await pc.readContract({ ...contract("ETHRegistry"), functionName: "getSubregistry", args: [name.split(".")[0]] } as any).catch(() => "0x0000000000000000000000000000000000000000"));
  return /^0x0{40}$/i.test(sub) ? null : sub;
}

const hasRootRoles = (pc: ReturnType<typeof client>, sub: string, roles: bigint, who: string) =>
  pc.readContract({ ...userRegistry(sub), functionName: "hasRootRoles", args: [roles, who] } as any).then(Boolean).catch(() => false);

/** Owner of `name`, its subregistry, and whether `addr` owns it or holds the operator roles on its subregistry. */
/** The agent key for a new agent: an agent re-created under the same name by its owner keeps its key, so its JAW permission and app links carry over. */
async function agentKeyFor(env: Env, name: string, addr: string): Promise<`0x${string}`> {
  const prev = await env.DB.prepare("SELECT agent_key_enc FROM agents WHERE name = ? AND lower(owner_address) = ?").bind(name, addr).first<{ agent_key_enc: string }>();
  return prev ? ((await decryptKey(env, prev.agent_key_enc)) as `0x${string}`) : generatePrivateKey();
}

async function nameAccess(env: Env, name: string, addr: string) {
  const pc = client(env);
  const [owner, sub] = await Promise.all([findOwner(pc, name, env.UNIVERSAL_RESOLVER), subregistryOf(pc, name)]);
  const owned = !!owner && owner.toLowerCase() === addr;
  const operator = !owned && !!sub && (await hasRootRoles(pc, sub, OPERATOR_ROLES.registrar, addr));
  return { owner, sub, owned, operator };
}

async function listZones(env: Env, addr: string) {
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
  return [...map.values()].sort((a, b) => a.added_at - b.added_at);
}
async function zoneView(env: Env, addr: string, zone: { name: string; added_at: number }) {
  const pc = client(env), like = `%.${zone.name}`, since = now() - DAY;
  const owned = "SELECT name FROM agents WHERE lower(owner_address) = ?1 AND name LIKE ?2";
  const [ags, logs, hourly, tools, mail, conns, owner] = await Promise.all([
    env.DB.prepare(`SELECT name FROM agents WHERE lower(owner_address) = ?1 AND name LIKE ?2 ORDER BY created_at`).bind(addr, like).all<any>(),
    env.DB.prepare(`SELECT ts, agent_name, connection_name, kind, tool, verdict, reason FROM logs WHERE agent_name IN (${owned}) ORDER BY id DESC LIMIT 200`).bind(addr, like).all<any>(),
    env.DB.prepare(`SELECT (ts / 3600) * 3600 h, SUM(verdict = 'ok') ok, SUM(verdict = 'refused') refused FROM logs WHERE agent_name IN (${owned}) AND ts > ?3 GROUP BY h ORDER BY h`).bind(addr, like, since).all<any>(),
    env.DB.prepare(`SELECT kind, COALESCE(tool, '') tool, SUM(verdict = 'ok') ok, SUM(verdict = 'refused') refused FROM logs WHERE agent_name IN (${owned}) AND ts > ?3 GROUP BY kind, tool ORDER BY ok + refused DESC`).bind(addr, like, since).all<any>(),
    env.DB.prepare(`SELECT id, agent_name, direction, from_addr, from_name, to_addr, subject, otp_code, read_at, received_at FROM messages WHERE agent_name IN (${owned}) ORDER BY received_at DESC LIMIT 50`).bind(addr, like).all<any>(),
    env.DB.prepare(`SELECT connection_name, agent_name, app, confirmed, created_at FROM connections WHERE agent_name IN (${owned}) ORDER BY created_at DESC`).bind(addr, like).all<any>(),
    findOwner(pc, zone.name, env.UNIVERSAL_RESOLVER),
  ]);
  const agents = await Promise.all(ags.results.map(async (x) => {
    const a = (await getAgent(env, x.name))!; const v = await gate(env, a);
    const c = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM connections WHERE agent_name = ?1) n, (SELECT COUNT(*) FROM messages WHERE agent_name = ?1 AND direction = 'in' AND read_at IS NULL) u").bind(a.name).first<{ n: number; u: number }>();
    return { name: a.name, live: v.ok, connections: c?.n ?? 0, unread: c?.u ?? 0, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`, mcp_url: `https://${a.hostname}/mcp`, hostname: a.hostname, resolver: a.resolver_address };
  }));
  const live = new Map(agents.map((a) => [a.name, a.live]));
  const connections = await Promise.all(conns.results.map(async (c) => {
    if (!live.get(c.agent_name)) return { ...c, scopes: [], status: "agent_revoked" };
    const v = await gate(env, (await getAgent(env, c.agent_name))!, c.connection_name);
    return { ...c, scopes: v.ok ? v.scopes : [], status: v.ok ? "active" : v.error };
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
    name: zone.name, added_at: zone.added_at, owner, owned: owner?.toLowerCase() === addr || (!!subregistry && !/^0x0{40}$/i.test(subregistry) && await hasRootRoles(pc, subregistry, OPERATOR_ROLES.registrar, addr)), role: owner?.toLowerCase() === addr ? "owner" : "operator", subregistry, expiry,
    universal_resolver: universalResolver(env.UNIVERSAL_RESOLVER).address, edge_domain: env.LIMEN_DOMAIN, mail_domain: env.MAIL_DOMAIN,
    agents, connections, logs: logs.results, hourly: hourly.results, tools: tools.results, mail: mail.results,
  };
}

async function messages(req: Request, env: Env, a: AgentRow, id?: string): Promise<Response> {
  if (!id && req.method === "GET") {
    const u = new URL(req.url), folder = u.searchParams.get("folder") === "sent" ? "out" : "in", q = (u.searchParams.get("q") ?? "").trim().toLowerCase();
    const like = `%${q.replace(/[%_]/g, "")}%`;
    const r = await env.DB.prepare("SELECT id, direction, from_addr, from_name, to_addr, subject, substr(text, 1, 160) snippet, otp_code, read_at, received_at FROM messages WHERE agent_name = ? AND direction = ? AND (? = '' OR lower(subject) LIKE ? OR lower(from_addr) LIKE ? OR lower(to_addr) LIKE ? OR lower(text) LIKE ?) ORDER BY received_at DESC LIMIT 100")
      .bind(a.name, folder, q, like, like, like, like).all<any>();
    const c = await env.DB.prepare("SELECT SUM(direction = 'in' AND read_at IS NULL) unread, SUM(direction = 'in') inbox, SUM(direction = 'out') sent FROM messages WHERE agent_name = ?").bind(a.name).first<any>();
    return json({ messages: r.results, counts: { unread: c?.unread ?? 0, inbox: c?.inbox ?? 0, sent: c?.sent ?? 0 } });
  }
  if (!id && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as any;
    const v = await gate(env, a);
    if (!v.ok) { await log(env, { agent_name: a.name, kind: "mail_out", tool: "console", verdict: "refused", reason: v.error }); return json({ error: "Agent is off: turn it on to send mail" }, 409); }
    if (!String(b.to ?? "").trim() || !String(b.subject ?? "").trim()) return json({ error: "To and subject are required" }, 400);
    try {
      const r = await sendAsAgent(env, a, { to: String(b.to), subject: String(b.subject), body: String(b.body ?? ""), replyTo: b.reply_to ? String(b.reply_to) : undefined });
      await log(env, { agent_name: a.name, kind: "mail_out", tool: "console", verdict: "ok" });
      return json(r);
    } catch (e: any) { return json({ error: e.message }, e instanceof SendError && e.code === "not_found" ? 400 : 502); }
  }
  if (!id) return json({ error: "method not allowed" }, 405);
  if (req.method === "DELETE") { await env.DB.prepare("DELETE FROM messages WHERE agent_name = ? AND id = ?").bind(a.name, id).run(); return json({ ok: true }); }
  const msg = await env.DB.prepare("SELECT * FROM messages WHERE agent_name = ? AND id = ?").bind(a.name, id).first<any>();
  if (!msg) return json({ error: "not_found" }, 404);
  if (req.method === "PATCH") { const b = (await req.json().catch(() => ({}))) as any; await env.DB.prepare("UPDATE messages SET read_at = ? WHERE id = ?").bind(b.unread ? null : now(), id).run(); return json({ ok: true }); }
  if (!msg.read_at) await env.DB.prepare("UPDATE messages SET read_at = ? WHERE id = ?").bind(now(), id).run();
  const { text, links, otp_code, otp_confidence, msg_id, ...rest } = msg;
  return json({ ...rest, text, links: JSON.parse(links ?? "[]"), otp: otp_code ? { code: otp_code, confidence: otp_confidence } : null });
}

const JAW_GRANT_GAS = 10n ** 14n;
const JAW_FACTORY = "0x5803c076563C85799989d42Fc00292A8aE52fa9E";
/** Deploys a signed-in JAW account on Sepolia from its ERC-6492 factory data, paid by the sponsor, so its owner actions skip a deploy in their first user operation. */
async function deployJawAccount(env: Env, account: string, signature: `0x${string}`) {
  if (!env.SPONSOR_KEY || !isErc6492Signature(signature)) return;
  const { address: factory, data } = parseErc6492Signature(signature), pc = client(env);
  if (!factory || !data || getAddress(factory) !== JAW_FACTORY) return;
  if (((await pc.getCode({ address: account as `0x${string}` })) ?? "0x") !== "0x") return;
  const sponsor = privateKeyToAccount(env.SPONSOR_KEY as `0x${string}`), r = await pc.call({ account: sponsor, to: factory, data });
  if (!r.data || getAddress(decodeAbiParameters([{ type: "address" }], r.data)[0]) !== getAddress(account)) return;
  await createWalletClient({ account: sponsor, chain: sepolia, transport: http(env.SEPOLIA_RPC_URL) }).sendTransaction({ to: factory, data });
}
export async function api(req: Request, env: Env, path: string): Promise<Response> {
  if (path === "/api/session/nonce" && req.method === "POST") {
    const { address } = (await req.json().catch(() => ({}))) as any;
    if (!/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) return json({ error: "address required" }, 400);
    const host = new URL(req.url).host, nonce = generateSiweNonce();
    const message = createSiweMessage({ domain: host, address: getAddress(address), statement: "Sign in to the Agentflare console.", uri: `https://${host}`, version: "1", chainId: 11155111, nonce, issuedAt: new Date(), expirationTime: new Date(Date.now() + 600_000) });
    await env.DB.prepare("INSERT INTO oauth_pending (id, agent_name, client_id, redirect_uri, code_challenge, scopes, address, message, expires_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(nonce, "", "console", "", "", "", address.toLowerCase(), message, now() + 600).run();
    return json({ nonce, message });
  }
  if (path === "/api/session/verify" && req.method === "POST") {
    const { nonce, signature } = (await req.json().catch(() => ({}))) as any;
    const p = await env.DB.prepare("SELECT * FROM oauth_pending WHERE id = ? AND client_id = 'console' AND expires_at > ?").bind(String(nonce ?? ""), now()).first<any>();
    if (!p) return json({ error: "expired" }, 400);
    await env.DB.prepare("DELETE FROM oauth_pending WHERE id = ?").bind(p.id).run();
    const good = await verifySignature(env, p.address, p.message, signature);
    if (!good) return json({ error: "bad signature" }, 403);
    await deployJawAccount(env, p.address, signature).catch(() => {});
    const token = randomToken(32);
    await env.DB.prepare("INSERT INTO tokens (token_hash, kind, client_id, connection_name, agent_name, expires_at) VALUES (?,?,?,?,?,?)").bind(await hashToken(env, token), "session", p.address, "", "", now() + SESSION_TTL).run();
    return json({ token, address: p.address, expires_in: SESSION_TTL });
  }
  if (path === "/api/session/key" && req.method === "POST") {
    // Sign-in by the browser's JAW session key: the key signs the nonce, and the owner's on-chain approval of its permission proves the account.
    const { nonce, signature, permission: pm } = (await req.json().catch(() => ({}))) as any;
    const p = await env.DB.prepare("SELECT * FROM oauth_pending WHERE id = ? AND client_id = 'console' AND expires_at > ?").bind(String(nonce ?? ""), now()).first<any>();
    if (!p) return json({ error: "expired" }, 400);
    await env.DB.prepare("DELETE FROM oauth_pending WHERE id = ?").bind(p.id).run();
    let perm: any;
    try {
      perm = { account: getAddress(pm.account), spender: getAddress(pm.spender), start: Number(pm.start), end: Number(pm.end), salt: BigInt(pm.salt), calls: (pm.calls as any[]).map((c) => ({ target: getAddress(c.target), selector: c.selector, checker: getAddress(c.checker ?? "0x0000000000000000000000000000000000000000") })), spends: [] };
    } catch { return json({ error: "bad permission" }, 400); }
    if (perm.spender.toLowerCase() !== p.address || perm.end <= now()) return json({ error: "session key does not match" }, 403);
    if (!(await verifySignature(env, p.address, p.message, signature))) return json({ error: "bad signature" }, 403);
    const approved = await client(env).readContract({ address: PERMISSIONS_MANAGER, abi: managerAbi, functionName: "isApproved", args: [perm] }).catch(() => false);
    if (!approved) return json({ error: "session not approved on-chain" }, 403);
    const account = perm.account.toLowerCase(), token = randomToken(32);
    await env.DB.prepare("INSERT INTO tokens (token_hash, kind, client_id, connection_name, agent_name, expires_at) VALUES (?,?,?,?,?,?)").bind(await hashToken(env, token), "session", account, "", "", Math.min(now() + SESSION_TTL, perm.end)).run();
    return json({ token, address: account, expires_in: SESSION_TTL });
  }
  if (path === "/api/session/logout" && req.method === "POST") {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
    if (m) await env.DB.prepare("DELETE FROM tokens WHERE token_hash = ? AND kind = 'session'").bind(await hashToken(env, m[1])).run();
    return json({ ok: true });
  }
  if (path === "/api/jaw/scope" && req.method === "GET") return json(sessionScope());
  if (path === "/api/jaw/topup" && req.method === "POST") {
    // Gas for the one JAW transaction that grants the session permission (and deploys the account); JAW's bundler has no paymaster for it.
    // Connecting proves nothing to the server, so unauthenticated requests are capped per address, per IP and per day.
    if (!env.SPONSOR_KEY) return json({ funded: false });
    const signed = await session(req, env), b = (await req.json().catch(() => ({}))) as any;
    let addr: string;
    try { addr = (signed ?? getAddress(String(b.address ?? ""))).toLowerCase(); } catch { return json({ error: "address required" }, 400); }
    const pc = client(env), account = addr as `0x${string}`;
    if ((await pc.getBalance({ address: account })) >= JAW_GRANT_GAS / 10n) return json({ funded: false });
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS jaw_topups (address TEXT PRIMARY KEY, ts INTEGER NOT NULL)").run();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS jaw_topup_log (k TEXT NOT NULL, ts INTEGER NOT NULL)").run();
    const last = await env.DB.prepare("SELECT ts FROM jaw_topups WHERE address = ?").bind(addr).first<{ ts: number }>();
    if (last && last.ts > now() - 86400) return json({ funded: false });
    const ip = "ip:" + (req.headers.get("cf-connecting-ip") ?? "unknown");
    const used = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM jaw_topup_log WHERE k = ?1 AND ts > ?2) ip, (SELECT COUNT(*) FROM jaw_topup_log WHERE ts > ?2) total").bind(ip, now() - 86400).first<{ ip: number; total: number }>();
    if (!signed && ((used?.ip ?? 0) >= 5 || (used?.total ?? 0) >= 300)) return json({ funded: false });
    await env.DB.prepare("INSERT OR REPLACE INTO jaw_topups (address, ts) VALUES (?, ?)").bind(addr, now()).run();
    await env.DB.prepare("INSERT INTO jaw_topup_log (k, ts) VALUES (?, ?)").bind(ip, now()).run();
    const sponsor = privateKeyToAccount(env.SPONSOR_KEY as `0x${string}`);
    const hash = await createWalletClient({ account: sponsor, chain: sepolia, transport: http(env.SEPOLIA_RPC_URL) }).sendTransaction({ to: account, value: JAW_GRANT_GAS });
    return json({ funded: true, hash });
  }
  const addr = await session(req, env);
  if (!addr) return json({ error: "sign in required" }, 401);
  if (path === "/api/bundler" && req.method === "POST") return bundler(req, env, addr);
  if (path === "/api/agents" && req.method === "GET") {
    const r = await env.DB.prepare("SELECT name, hostname, created_at FROM agents WHERE lower(owner_address) = ? ORDER BY created_at DESC").bind(addr).all<any>();
    const agents = await Promise.all(r.results.map(async (x) => { const a = (await getAgent(env, x.name))!; const v = await gate(env, a); const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM connections WHERE agent_name = ?1) n, (SELECT COUNT(*) FROM messages WHERE agent_name = ?1 AND direction = 'in' AND read_at IS NULL) u").bind(a.name).first<{ n: number; u: number }>(); return { name: a.name, live: v.ok, connections: n?.n ?? 0, unread: n?.u ?? 0, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`, mcp_url: `https://${a.hostname}/mcp` }; }));
    return json({ address: addr, agents });
  }
  if (path === "/api/agents/prepare" && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as any;
    const parent = String(b.parent ?? "").toLowerCase().trim(), label = String(b.label ?? "").toLowerCase().trim();
    if (!isValidLabel(label)) return json({ error: "label: lowercase a-z, 0-9 and single hyphens" }, 400);
    const name = `${label}.${parent}`;
    let host: string, local: string;
    try { host = nameToHost(name, env.LIMEN_DOMAIN); local = nameToEmailLocal(name); } catch (e: any) { return json({ error: e.message }, 400); }
    const pc = client(env), reg = registrarFor(parent);
    if (reg) {
      if (await findOwner(pc, name, env.UNIVERSAL_RESOLVER)) return json({ error: `${name} is already registered` }, 409);
      const lease = Math.min(Math.max(1, Number(b.lease_days ?? 30)) * 86400, reg.maxLease);
      const pk = await agentKeyFor(env, name, addr), agentKey = privateKeyToAccount(pk).address;
      try {
        const expiresAt = BigInt(now() + CONSENT_TTL), signature = await privateKeyToAccount(pk).signTypedData(consentTypedData(name, CHAIN, CHAIN, agentKey, expiresAt));
        const tx = await buildRegistrarCreateTx(pc, reg, { owner: addr as `0x${string}`, label, parent, agentKey, mcpUrl: `https://${host}/mcp`, email: `${local}@${env.MAIL_DOMAIN}`, context: String(b.context ?? `Agentflare agent ${name}`).slice(0, 280), lease, consent: { expiresAt, signature } });
        await env.DB.prepare("INSERT OR REPLACE INTO agents_pending (name, owner_address, agent_key_address, agent_key_enc, resolver_address, created_at) VALUES (?,?,?,?,?,?)").bind(name, addr, agentKey, await encryptKey(env, pk), reg.address, now()).run();
        return json({ name, registrar: reg.address, agent_key: agentKey, txs: [{ ...tx, from: addr }] });
      } catch (e: any) { return json({ error: `registrar refused: ${e.shortMessage ?? e.message}` }, 400); }
    }
    const access = await nameAccess(env, parent, addr);
    if (!access.owned && !access.operator) return json({ error: `${parent} is not owned by ${addr} in ENSv2, and ${addr} holds no operator roles on it` }, 403);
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
    const pk = await agentKeyFor(env, name, addr), agentKey = privateKeyToAccount(pk).address;
    try {
      const expiresAt = BigInt(now() + CONSENT_TTL), signature = await privateKeyToAccount(pk).signTypedData(consentTypedData(name, CHAIN, CHAIN, agentKey, expiresAt));
      const r = await buildCreateTxs(pc, { owner: addr as `0x${string}`, parent, label, agentKey, mcpUrl: `https://${host}/mcp`, email: `${local}@${env.MAIL_DOMAIN}`, context: String(b.context ?? `Agentflare agent ${name}`).slice(0, 280), consent: { expiresAt, signature } });
      await env.DB.prepare("INSERT OR REPLACE INTO agents_pending (name, owner_address, agent_key_address, agent_key_enc, resolver_address, created_at) VALUES (?,?,?,?,?,?)").bind(name, addr, agentKey, await encryptKey(env, pk), r.resolver, now()).run();
      return json({ name, resolver: r.resolver, agent_key: agentKey, txs: r.txs.map((t) => ({ ...t, from: addr })) });
    } catch (e: any) { return json({ error: `could not build transactions: ${e.shortMessage ?? e.message}` }, 400); }
  }
  // Free first name: the sponsor pays gas and the registrar creates the agent for the signed-in account.
  if (path === "/api/names/check" && req.method === "GET") {
    const name = String(new URL(req.url).searchParams.get("name") ?? "").toLowerCase().trim(), dot = name.indexOf(".");
    const label = name.slice(0, dot), parent = name.slice(dot + 1);
    if (dot < 1 || !isValidLabel(label)) return json({ name, available: false, reason: "Use lowercase letters, numbers and single hyphens" });
    const [owner, row] = await Promise.all([findOwner(client(env), name, env.UNIVERSAL_RESOLVER), getAgent(env, name)]);
    if (owner || row) return json({ name, available: false, reason: `${name} is taken` });
    return json({ name, available: true, parent });
  }
  if (path === "/api/agents/claim" && req.method === "POST") {
    const parent = "agentflare.eth", reg = registrarFor(parent), pc = client(env);
    if (!reg?.sponsor || !env.SPONSOR_KEY) return json({ error: "Free names are not available right now" }, 503);
    const label = String(((await req.json().catch(() => ({}))) as any).label ?? "").toLowerCase().trim();
    if (!isValidLabel(label)) return json({ error: "Use lowercase letters, numbers and single hyphens" }, 400);
    const name = `${label}.${parent}`, host = nameToHost(name, env.LIMEN_DOMAIN), local = nameToEmailLocal(name);
    if (Number(await pc.readContract({ address: reg.address, abi: reg.abi, functionName: "agentCount", args: [addr] } as any)) > 0)
      return json({ error: "You already have your free name. Create more agents from agentflare.eth." }, 409);
    if (await findOwner(pc, name, env.UNIVERSAL_RESOLVER)) return json({ error: `${name} is taken` }, 409);
    const pk = await agentKeyFor(env, name, addr), agentKey = privateKeyToAccount(pk).address;
    const expiresAt = BigInt(now() + CONSENT_TTL), signature = await privateKeyToAccount(pk).signTypedData(consentTypedData(name, CHAIN, CHAIN, agentKey, expiresAt));
    const params = registrarCreateParams({ owner: addr as `0x${string}`, label, parent, agentKey, mcpUrl: `https://${host}/mcp`, email: `${local}@${env.MAIL_DOMAIN}`, context: `Agent ${name} on Agentflare`, lease: 90 * DAY, consent: { expiresAt, signature } });
    const sponsor = privateKeyToAccount(env.SPONSOR_KEY as `0x${string}`), call = { address: reg.address, abi: reg.abi, functionName: "createAgentFor", args: [addr, params], account: sponsor } as any;
    try {
      const gas = await pc.estimateContractGas(call);
      await env.DB.prepare("INSERT OR REPLACE INTO agents_pending (name, owner_address, agent_key_address, agent_key_enc, resolver_address, created_at) VALUES (?,?,?,?,?,?)").bind(name, addr, agentKey, await encryptKey(env, pk), reg.address, now()).run();
      const hash = await createWalletClient({ account: sponsor, chain: sepolia, transport: http(env.SEPOLIA_RPC_URL) }).writeContract({ ...call, gas: (gas * 13n) / 10n });
      return json({ name, tx: hash });
    } catch (e: any) { return json({ error: `could not claim ${name}: ${e.shortMessage ?? e.message}` }, 400); }
  }
  if (path === "/api/agents/confirm" && req.method === "POST") {
    const { name } = (await req.json().catch(() => ({}))) as any;
    const p = await env.DB.prepare("SELECT * FROM agents_pending WHERE name = ? AND owner_address = ?").bind(String(name ?? ""), addr).first<any>();
    if (!p) return json({ error: "nothing pending for that name" }, 404);
    const pc = client(env), sp = splitName(p.name), reg = registrarFor(sp.parent);
    if (reg && p.resolver_address.toLowerCase() === reg.address.toLowerCase()) {
      const l = await readLease(pc, reg, sp.label);
      if (!l.managed || !l.resolver) return json({ error: "not visible on-chain yet" }, 409);
      p.resolver_address = l.resolver;
    }
    const g = await readGate(pc, { urOverride: env.UNIVERSAL_RESOLVER, agentName: p.name, resolver: p.resolver_address, agentKey: p.agent_key_address, block: await pc.getBlockNumber() });
    if (g.resolverOnChain?.toLowerCase() !== p.resolver_address.toLowerCase() || !g.agentKeyLive) return json({ error: "not visible on-chain yet", resolves: !!g.resolverOnChain, live: g.agentKeyLive }, 409);
    // A name that lapsed and was taken by a new owner is a new agent: drop the previous owner's mail, apps, tokens and wallet link.
    const prev = await env.DB.prepare("SELECT owner_address FROM agents WHERE name = ?").bind(p.name).first<{ owner_address: string }>();
    if (prev && prev.owner_address.toLowerCase() !== String(p.owner_address).toLowerCase()) {
      await env.DB.batch(["messages", "connections", "tokens", "agent_wallets", "payments"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE agent_name = ?`).bind(p.name)));
    }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO agents (name, hostname, email_local, agent_key_address, agent_key_enc, owner_address, resolver_address, created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET agent_key_address = excluded.agent_key_address, agent_key_enc = excluded.agent_key_enc, owner_address = excluded.owner_address, resolver_address = excluded.resolver_address").bind(p.name, nameToHost(p.name, env.LIMEN_DOMAIN), nameToEmailLocal(p.name), p.agent_key_address, p.agent_key_enc, p.owner_address, p.resolver_address, now()),
      env.DB.prepare("DELETE FROM agents_pending WHERE name = ?").bind(p.name),
    ]);
    return json({ name: p.name, mcp_url: `https://${nameToHost(p.name, env.LIMEN_DOMAIN)}/mcp`, email: `${nameToEmailLocal(p.name)}@${env.MAIL_DOMAIN}` });
  }
  if (path === "/api/zones" && req.method === "GET") return json({ address: addr, zones: await listZones(env, addr) });
  if (path === "/api/zones/inspect" && req.method === "POST") {
    const ib = (await req.json().catch(() => ({}))) as any;
    const name = String(ib.name ?? "").toLowerCase().trim();
    if (!/^[a-z0-9-]+\.eth$/.test(name)) return json({ error: "Enter a second-level ENS name like example.eth" }, 400);
    // `as`: the owner wallet connected for delegation, when it is not the signed-in account.
    const who = /^0x[0-9a-fA-F]{40}$/.test(String(ib.as ?? "")) ? String(ib.as).toLowerCase() : addr;
    const a = await nameAccess(env, name, who), mine = who === addr ? a : await nameAccess(env, name, addr);
    if (!a.owner) return json({ error: `${name} is not registered in ENSv2 on Sepolia` }, 404);
    const pc = client(env);
    const expiry = Number(await pc.readContract({ ...contract("ETHRegistry"), functionName: "findExpiry", args: [name.split(".")[0]] } as any).catch(() => 0));
    const canDelegate = a.owned && !!a.sub && (await hasRootRoles(pc, a.sub, OPERATOR_BITMAP << 128n, who));
    const imported = !!(await env.DB.prepare("SELECT 1 FROM zones WHERE name = ? AND owner_address = ?").bind(name, addr).first());
    return json({ name, owner: a.owner, owned: a.owned, operator: mine.operator, subregistry: a.sub, expiry, can_delegate: canDelegate, imported });
  }
  if (path === "/api/zones/operator" && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as any;
    // `owner`: the owner wallet signs the grant; the operator defaults to the signed-in (passkey) account.
    const owner = /^0x[0-9a-fA-F]{40}$/.test(String(b.owner ?? "")) ? String(b.owner).toLowerCase() : addr;
    const name = String(b.name ?? "").toLowerCase().trim(), operator = String(b.operator ?? (owner !== addr ? addr : ""));
    if (!/^0x[0-9a-fA-F]{40}$/.test(operator)) return json({ error: "Operator must be an Ethereum address" }, 400);
    if (operator.toLowerCase() === owner) return json({ error: "The operator must be a different account from the owner" }, 400);
    const a = await nameAccess(env, name, owner);
    if (!a.owned) return json({ error: `Only the owner of ${name} can change its operators` }, 403);
    if (!a.sub) return json({ error: `${name} has no subname registry, so there is nothing to delegate` }, 409);
    const fn = b.revoke ? "revokeRootRoles" : "grantRootRoles";
    return json({ tx: { from: owner, to: a.sub, data: encodeFunctionData({ abi: contract("UserRegistryImpl").abi, functionName: fn, args: [OPERATOR_BITMAP, operator] } as any) }, roles: OPERATOR_BITMAP.toString() });
  }
  if (path === "/api/zones" && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as any;
    const name = String(b.name ?? "").toLowerCase().trim();
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(name)) return json({ error: "Enter an ENS name like example.eth" }, 400);
    const a = await nameAccess(env, name, addr);
    if (!a.owner) return json({ error: `${name} is not registered in ENSv2 on Sepolia` }, 404);
    if (!a.owned && !a.operator) return json({ error: `${name} is owned by ${a.owner}, and your wallet holds no operator roles on it` }, 403);
    const rows = [addr];
    if (b.operator && a.owned) {
      const op = String(b.operator).toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(op) || !a.sub || !(await hasRootRoles(client(env), a.sub, OPERATOR_BITMAP, op))) return json({ error: "The operator does not hold the roles on-chain yet" }, 409);
      rows.push(op);
    }
    for (const r of rows) await env.DB.prepare("INSERT OR IGNORE INTO zones (name, owner_address, added_at) VALUES (?,?,?)").bind(name, r, now()).run();
    return json({ name, role: a.owned ? "owner" : "operator" });
  }
  const z = /^\/api\/zones\/([a-z0-9.-]+\.eth)$/.exec(path);
  if (z) {
    const zone = (await listZones(env, addr)).find((x) => x.name === z[1]);
    if (!zone) return json({ error: "not_found" }, 404);
    if (req.method === "DELETE") {
      if (zone.agents) return json({ error: "This name still has agents" }, 409);
      await env.DB.prepare("DELETE FROM zones WHERE name = ? AND owner_address = ?").bind(zone.name, addr).run();
      return json({ ok: true });
    }
    const reg = registrarFor(zone.name);
    return json({ ...(await zoneView(env, addr, zone)), registrar: reg ? { address: reg.address, max_lease_days: Math.floor(reg.maxLease / 86400), max_agents: reg.maxAgentsPerOwner } : null });
  }
  const m = /^\/api\/agents\/([a-z0-9.-]+\.eth)(\/tx|\/wallet|\/messages(?:\/([A-Za-z0-9_-]+))?)?$/.exec(path);
  if (m) {
    const a = await ownAgent(env, addr, m[1]);
    if (!a) return json({ error: "not your agent" }, 404);
    if (!m[2]) return json(await agentView(env, a));
    if (m[2].startsWith("/messages")) return messages(req, env, a, m[3]);
    if (m[2] === "/wallet") {
      if (req.method === "DELETE") { await env.DB.prepare("DELETE FROM agent_wallets WHERE agent_name = ?").bind(a.name).run(); return json({ ok: true }); }
      const w = (await req.json().catch(() => ({}))) as any;
      try {
        const p = await checkPermission(env, a, String(w.account ?? ""), String(w.permission_id ?? ""));
        await env.DB.prepare("INSERT OR REPLACE INTO agent_wallets (agent_name, account, permission_id, allowance_wei, unit, expires_at, created_at) VALUES (?,?,?,?,?,?,?)").bind(a.name, p.account, p.permission_id, p.allowance_wei, p.unit, p.expires_at, now()).run();
        return json({ ok: true, wallet: await walletStatus(env, a) });
      } catch (e: any) { return json({ error: e instanceof WalletError ? e.message : `could not read the JAW permission: ${String(e?.message ?? e).slice(0, 200)}` }, 400); }
    }
    const b = (await req.json().catch(() => ({}))) as any;
    const conn = String(b.connection ?? "");
    let data: `0x${string}`, to = a.resolver_address;
    const sp = splitName(a.name), reg = await registrarOf(client(env), sp.parent, sp.label), lease = reg ? await readLease(client(env), reg, sp.label).catch(() => null) : null;
    if (reg && lease?.managed) {
      to = reg.address;
      if (b.action === "revoke_agent" || b.action === "restore_agent") return json({ tx: { from: addr, to, data: registrarCall(reg, b.action === "revoke_agent" ? "switchOff" : "switchOn", [sp.label]) } });
      if (b.action === "renew") return json({ tx: { from: addr, to, data: registrarCall(reg, "renew", [sp.label, BigInt(Math.max(1, Number(b.days ?? 30)) * 86400)]) } });
      if (b.action === "set_guardian") {
        if (!/^0x[0-9a-fA-F]{40}$/.test(String(b.guardian ?? ""))) return json({ error: "guardian must be an address" }, 400);
        return json({ tx: { from: addr, to, data: registrarCall(reg, "setGuardian", [sp.label, b.guardian, b.enabled !== false]) } });
      }
      to = a.resolver_address;
    }
    switch (b.action) {
      case "revoke_agent": case "restore_agent":
        data = b.action === "restore_agent" ? grantStatusRole(a.name, a.agent_key_address as `0x${string}`) : revokeStatusRole(a.agent_key_address as `0x${string}`); break;
      case "revoke_app": case "restore_app":
        if (!conn.endsWith(`.${a.name}`)) return json({ error: "connection must be a child of the agent" }, 400);
      {
        // Revoking keeps the app's own scopes in a side record so Restore brings back exactly what the owner granted.
        const t = await resolveTexts(client(env), conn, [SCOPES_KEY, LEGACY_SCOPES_KEY, REVOKED_SCOPES_KEY], env.UNIVERSAL_RESOLVER);
        const set = (k: string, v: string) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsEncode(conn), k, v] });
        const calls = b.action === "revoke_app"
          ? [set(SCOPES_KEY, ""), set(LEGACY_SCOPES_KEY, ""), set(REVOKED_SCOPES_KEY, t[SCOPES_KEY] || t[LEGACY_SCOPES_KEY] || t[REVOKED_SCOPES_KEY] || "")]
          : [set(SCOPES_KEY, t[SCOPES_KEY] || t[REVOKED_SCOPES_KEY] || t[LEGACY_SCOPES_KEY] || SCOPES.join(",")), set(LEGACY_SCOPES_KEY, ""), set(REVOKED_SCOPES_KEY, "")];
        data = encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] }); break;
      }
      case "publish_accounts": {
        const pk = (await decryptKey(env, a.agent_key_enc)) as `0x${string}`, expiresAt = BigInt(now() + CONSENT_TTL);
        const signature = await privateKeyToAccount(pk).signTypedData(consentTypedData(a.name, CHAIN, CHAIN, a.agent_key_address as `0x${string}`, expiresAt));
        data = encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [accountSetters(a.name, CHAIN, a.agent_key_address as `0x${string}`, expiresAt, signature)] }); break;
      }
      case "publish_wallet": {
        const w = await getWallet(env, a.name);
        if (!w) return json({ error: "connect a JAW wallet first" }, 400);
        data = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsEncode(a.name), "agentflare-wallet", w.account] }); break;
      }
      default: return json({ error: "unknown action" }, 400);
    }
    return json({ tx: { from: addr, to, data } });
  }
  return json({ error: "not_found" }, 404);
}
