import { type Context, Hono } from "hono";
import { createWalletClient, getAddress, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { createSiweMessage, generateSiweNonce } from "viem/siwe";
import { managerAbi, PERMISSIONS_MANAGER, sessionScope } from "../bundler";
import { JAW_GRANT_GAS, SESSION_TTL } from "../constants";
import { hashToken, json, now, randomToken } from "../env";
import { client } from "../gate";
import { deployJawAccount, session } from "../services/session";
import { type AppEnv } from "../types";
import { verifySignature } from "../wallet";

const ctx = (c: Context<AppEnv>) => ({ req: c.req.raw, env: c.env, addr: c.get("addr") });

/** Console sign-in and the JAW account setup that precedes it. Public: no session token needed. */
export const sessionRoutes = new Hono<AppEnv>()
  .get("/api/config", (c) => json({ jaw_api_key: c.env.JAW_API_KEY ?? "", jaw_keys_url: c.env.JAW_KEYS_URL ?? "", reown_project_id: c.env.REOWN_PROJECT_ID ?? "" }))
  .post("/api/session/nonce", async (c) => {
    const { req, env } = ctx(c);
    const { address } = (await req.json().catch(() => ({}))) as any;
    if (!/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) return json({ error: "address required" }, 400);
    const host = new URL(req.url).host, nonce = generateSiweNonce();
    const message = createSiweMessage({ domain: host, address: getAddress(address), statement: "Sign in to the Agentflare console.", uri: `https://${host}`, version: "1", chainId: 11155111, nonce, issuedAt: new Date(), expirationTime: new Date(Date.now() + 600_000) });
    await env.DB.prepare("INSERT INTO oauth_pending (id, agent_name, client_id, redirect_uri, code_challenge, scopes, address, message, expires_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(nonce, "", "console", "", "", "", address.toLowerCase(), message, now() + 600).run();
    return json({ nonce, message });
  })
  .post("/api/session/verify", async (c) => {
    const { req, env } = ctx(c);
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
  })
  .post("/api/session/key", async (c) => {
    const { req, env } = ctx(c);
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
  })
  .post("/api/session/logout", async (c) => {
    const { req, env } = ctx(c);
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
    if (m) await env.DB.prepare("DELETE FROM tokens WHERE token_hash = ? AND kind = 'session'").bind(await hashToken(env, m[1])).run();
    return json({ ok: true });
  })
  .get("/api/jaw/scope", async (c) => {
    return json(sessionScope());
  })
  .post("/api/jaw/topup", async (c) => {
    const { req, env } = ctx(c);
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
  });
