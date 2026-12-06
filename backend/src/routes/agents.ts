import { type Context, Hono } from "hono";
import { createWalletClient, encodeFunctionData, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { bundler } from "../bundler";
import { CHAIN, CONSENT_TTL, DAY } from "../constants";
import { accountSetters, consentTypedData } from "../ens/accounts";
import { buildCreateTxs, buildResumeTxs, grantStatusRole, revokeStatusRole } from "../ens/create";
import { registerCall, registeredId, registrationKey, registrationUri } from "../ens/erc8004";
import { dnsEncode, findOwner, LEGACY_SCOPES_KEY, readGate, resolverAbi, resolveTexts, SCOPES_KEY } from "../ens/index";
import { isValidLabel, nameToEmailLocal, nameToHost } from "../ens/names";
import { buildRegistrarCreateTx, readLease, registrarCall, registrarCreateParams, registrarFor, registrarOf, splitName } from "../ens/registrar";
import { decryptKey, encryptKey, getAgent, json, now } from "../env";
import { client, gate } from "../gate";
import { messageRoutes } from "../routes/messages";
import { agentKeyFor, agentView, ownAgent } from "../services/agents";
import { nameAccess, REVOKED_SCOPES_KEY } from "../services/zones";
import { SCOPES } from "../shared/index";
import { type AppEnv } from "../types";
import { checkPermission, getWallet, WalletError, walletStatus } from "../wallet";

const ctx = (c: Context<AppEnv>) => ({ req: c.req.raw, env: c.env, addr: c.get("addr") });

/** Agents of the signed-in owner: creation, the free name, wallet links and owner actions. */
export const agentRoutes = new Hono<AppEnv>()
  .post("/api/bundler", async (c) => {
    const { req, env, addr } = ctx(c);
    return bundler(req, env, addr);
  })
  .get("/api/agents", async (c) => {
    const { env, addr } = ctx(c);
    const r = await env.DB.prepare("SELECT name, hostname, created_at FROM agents WHERE lower(owner_address) = ? ORDER BY created_at DESC").bind(addr).all<any>();
    const agents = await Promise.all(r.results.map(async (x) => { const a = (await getAgent(env, x.name))!; const v = await gate(env, a); const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM connections WHERE agent_name = ?1) n, (SELECT COUNT(*) FROM messages WHERE agent_name = ?1 AND direction = 'in' AND read_at IS NULL) u").bind(a.name).first<{ n: number; u: number }>(); return { name: a.name, live: v.ok, connections: n?.n ?? 0, unread: n?.u ?? 0, email: `${nameToEmailLocal(a.name)}@${env.MAIL_DOMAIN}`, mcp_url: `https://${a.hostname}/mcp` }; }));
    return json({ address: addr, agents });
  })
  .post("/api/agents/prepare", async (c) => {
    const { req, env, addr } = ctx(c);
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
        const r = await buildResumeTxs(pc, { owner: addr as `0x${string}`, parent, label, agentKey: pend.agent_key_address, resolver: pend.resolver_address, registered, live: g.agentKeyLive });
        return json({ name, resolver: pend.resolver_address, agent_key: pend.agent_key_address, resume: true, txs: r.txs.map((t) => ({ ...t, from: addr })) });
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
  })
  .get("/api/names/check", async (c) => {
    const { req, env } = ctx(c);
    const name = String(new URL(req.url).searchParams.get("name") ?? "").toLowerCase().trim(), dot = name.indexOf(".");
    const label = name.slice(0, dot), parent = name.slice(dot + 1);
    if (dot < 1 || !isValidLabel(label)) return json({ name, available: false, reason: "Use lowercase letters, numbers and single hyphens" });
    const [owner, row] = await Promise.all([findOwner(client(env), name, env.UNIVERSAL_RESOLVER), getAgent(env, name)]);
    if (owner || row) return json({ name, available: false, reason: `${name} is taken` });
    return json({ name, available: true, parent });
  })
  .post("/api/agents/claim", async (c) => {
    const { req, env, addr } = ctx(c);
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
  })
  .post("/api/agents/confirm", async (c) => {
    const { req, env, addr } = ctx(c);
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
  })
  .get("/api/agents/:name{[a-z0-9.-]+\\.eth}", async (c) => {
    const { req, env, addr } = ctx(c);
    const a = await ownAgent(env, addr, c.req.param("name"));
    if (!a) return json({ error: "not your agent" }, 404);
    return json(await agentView(env, a));
  })
  .post("/api/agents/:name{[a-z0-9.-]+\\.eth}/wallet", async (c) => {
    const { req, env, addr } = ctx(c);
    const a = await ownAgent(env, addr, c.req.param("name"));
    if (!a) return json({ error: "not your agent" }, 404);
    const w = (await req.json().catch(() => ({}))) as any;
    try {
      const p = await checkPermission(env, a, String(w.account ?? ""), String(w.permission_id ?? ""));
      await env.DB.prepare("INSERT OR REPLACE INTO agent_wallets (agent_name, account, permission_id, allowance_wei, unit, expires_at, created_at) VALUES (?,?,?,?,?,?,?)").bind(a.name, p.account, p.permission_id, p.allowance_wei, p.unit, p.expires_at, now()).run();
      return json({ ok: true, wallet: await walletStatus(env, a) });
    } catch (e: any) { return json({ error: e instanceof WalletError ? e.message : `could not read the wallet permission: ${String(e?.message ?? e).slice(0, 200)}` }, 400); }
  })
  .delete("/api/agents/:name{[a-z0-9.-]+\\.eth}/wallet", async (c) => {
    const { req, env, addr } = ctx(c);
    const a = await ownAgent(env, addr, c.req.param("name"));
    if (!a) return json({ error: "not your agent" }, 404);
    await env.DB.prepare("DELETE FROM agent_wallets WHERE agent_name = ?").bind(a.name).run(); return json({ ok: true });
  })
  .post("/api/agents/:name{[a-z0-9.-]+\\.eth}/tx", async (c) => {
    const { req, env, addr } = ctx(c);
    const a = await ownAgent(env, addr, c.req.param("name"));
    if (!a) return json({ error: "not your agent" }, 404);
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
    case "erc8004_register":
      return json({ tx: { from: addr, ...registerCall(a.hostname) } });
    case "erc8004_link": {
      // A registration hash records the minted id; without one, the stored id is linked again.
      let id = a.erc8004_id ?? null;
      if (b.hash !== undefined) {
        const hash = String(b.hash);
        if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return json({ error: "hash must be a transaction hash" }, 400);
        id = await registeredId(client(env), hash as `0x${string}`, a.owner_address, registrationUri(a.hostname)).catch(() => null);
        if (!id) return json({ error: "that transaction did not register this agent on ERC-8004" }, 400);
        await env.DB.prepare("UPDATE agents SET erc8004_id = ? WHERE name = ?").bind(id, a.name).run();
      }
      if (!id) return json({ error: "register on ERC-8004 first" }, 400);
      data = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsEncode(a.name), registrationKey(id), "1"] }); break;
    }
    case "publish_wallet": {
      const w = await getWallet(env, a.name);
      if (!w) return json({ error: "connect a wallet first" }, 400);
      data = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsEncode(a.name), "agentflare-wallet", w.account] }); break;
    }
    default: return json({ error: "unknown action" }, 400);
  }
  return json({ tx: { from: addr, to, data } });
  })
  .route("/", messageRoutes);
