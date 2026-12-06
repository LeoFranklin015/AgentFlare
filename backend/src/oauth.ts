import { getAddress, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage, generateSiweNonce } from "viem/siwe";
import { appGrant, keyGas, newAppKey, openAppKey, parsePermission, parsePolicy, sealedKeyOf, serializePermission, withSealedKey, type Call } from "./app-keys";
import { appRegisterCall } from "./ens/apps";
import { encodeConnectionRecords, findOwner } from "./ens/index";
import { isValidLabel } from "./ens/names";
import { SCOPES } from "./shared/index";
import { type AgentRow, type Env, hashToken, json, now, randomToken, sha256b64u } from "./env";
import { client } from "./gate";
import { verifySignature } from "./wallet";

const ACCESS_TTL = 24 * 3600, REFRESH_TTL = 30 * 24 * 3600;
const err = (error: string, desc: string, status = 400) => json({ error, error_description: desc }, status);

export const protectedResource = (origin: string) => json({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: SCOPES, bearer_methods_supported: ["header"] });
export const authServerMetadata = (origin: string) => json({
  issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`,
  response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"], scopes_supported: SCOPES,
});

export async function register(req: Request, env: Env) {
  const b = (await req.json().catch(() => ({}))) as any;
  const uris: string[] = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u: any) => typeof u === "string" && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(u)) : [];
  if (!uris.length) return err("invalid_redirect_uri", "https redirect_uris required");
  const client_id = randomToken(16), client_name = String(b.client_name ?? "app").slice(0, 80);
  await env.DB.prepare("INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES (?,?,?,?)").bind(client_id, client_name, JSON.stringify(uris), now()).run();
  return json({ client_id, client_name, redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], client_id_issued_at: now() }, 201);
}

const appLabel = (clientName: string) => { const l = clientName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-")[0] || "app"; return isValidLabel(l) ? l.slice(0, 32) : "app"; };

export async function authorize(req: Request, env: Env, agent: AgentRow) {
  const u = new URL(req.url), q = u.searchParams;
  const c = await env.DB.prepare("SELECT * FROM oauth_clients WHERE client_id = ?").bind(q.get("client_id") ?? "").first<any>();
  if (!c) return new Response("unknown client_id", { status: 400 });
  const redirect = q.get("redirect_uri") ?? JSON.parse(c.redirect_uris)[0];
  if (!JSON.parse(c.redirect_uris).includes(redirect)) return new Response("redirect_uri not registered", { status: 400 });
  if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !q.get("code_challenge")) return new Response("PKCE S256 code flow required", { status: 400 });
  const id = randomToken(16);
  await env.DB.prepare("INSERT INTO oauth_pending (id, agent_name, client_id, redirect_uri, code_challenge, state, scopes, expires_at) VALUES (?,?,?,?,?,?,?,?)")
    .bind(id, agent.name, c.client_id, redirect, q.get("code_challenge"), q.get("state"), SCOPES.join(","), now() + 900).run();
  const label = appLabel(c.client_name ?? "app");
  const consent = new URLSearchParams({ id, agent: agent.name, app: c.client_name ?? "app", connection: `${label}.${agent.name}`, scopes: SCOPES.join(",") });
  return Response.redirect(`${u.origin}/connect/?${consent}`, 302);
}

/**
 * Consent API used by the consent page: start (message) -> siwe (verify owner, calls to send) -> complete (tx hash -> code).
 * With `wallet:spend` and a `spend` choice, the calls also authorize a new session key for this app; the sealed key goes
 * back to the page and then into the OAuth code, never into the database.
 */
export async function consentApi(req: Request, env: Env, agent: AgentRow, step: string) {
  const b = (await req.json().catch(() => ({}))) as any;
  const p = await env.DB.prepare("SELECT * FROM oauth_pending WHERE id = ? AND agent_name = ? AND expires_at > ?").bind(String(b.id ?? ""), agent.name, now()).first<any>();
  if (!p) return err("invalid_request", "authorization expired; restart from the app");
  if (step === "start") {
    const address = String(b.address ?? "").toLowerCase(), scopes = (b.scopes as string[] ?? []).filter((s) => (SCOPES as readonly string[]).includes(s));
    if (!/^0x[0-9a-f]{40}$/.test(address) || !scopes.length) return err("invalid_request", "address and at least one scope required");
    const host = new URL(req.url).host;
    const message = createSiweMessage({ domain: host, address: getAddress(address), statement: `Authorize an app to act as ${agent.name} with scopes: ${scopes.join(", ")}`, uri: `https://${host}/authorize`, version: "1", chainId: 11155111, nonce: generateSiweNonce(), issuedAt: new Date(), expirationTime: new Date(p.expires_at * 1000) });
    await env.DB.prepare("UPDATE oauth_pending SET address = ?, message = ?, scopes = ? WHERE id = ?").bind(address, message, scopes.join(","), p.id).run();
    return json({ message });
  }
  if (step === "siwe") {
    if (!p.message) return err("invalid_request", "start first");
    const good = await verifySignature(env, p.address, p.message, b.signature);
    if (!good) return err("access_denied", "bad signature", 403);
    const owner = (await findOwner(client(env), agent.name, env.UNIVERSAL_RESOLVER)) ?? agent.owner_address;
    if (owner.toLowerCase() !== p.address) return err("access_denied", `only the owner of ${agent.name} (${owner}) can authorize apps`, 403);
    const c = await env.DB.prepare("SELECT client_name FROM oauth_clients WHERE client_id = ?").bind(p.client_id).first<any>();
    const connection = `${appLabel(c?.client_name ?? "app")}.${agent.name}`;
    const consent: Call = { to: agent.resolver_address, data: encodeConnectionRecords(connection, p.scopes, c?.client_name ?? "app") };
    const register = await appRegisterCall(client(env), { connection, agentName: agent.name, owner: getAddress(p.address), resolver: agent.resolver_address as Address });
    let calls: Call[] = register ? [register, consent] : [consent], session: string | undefined, permission: string | null = null;
    if (b.spend && p.scopes.split(",").includes("wallet:spend")) {
      let policy;
      try { policy = parsePolicy(b.spend); } catch (e: any) { return err("invalid_request", e.message); }
      const gas = keyGas(await client(env).getGasPrice());
      const key = await newAppKey(env, connection), grant = appGrant(p.address as Address, key.address, policy, gas);
      calls = [...calls, ...grant.calls]; session = key.sealed; permission = serializePermission(grant.permission);
    }
    await env.DB.prepare("UPDATE oauth_pending SET verified = 1, connection_name = ?, permission = ? WHERE id = ?").bind(connection, permission, p.id).run();
    return json({ connection, tx: { from: p.address, ...consent }, calls, session });
  }
  if (step === "complete") {
    if (!p.verified || !/^0x[0-9a-fA-F]{64}$/.test(String(b.tx_hash ?? ""))) return err("invalid_request", "verified sign-in and tx_hash required");
    let sealed: string | null = null;
    if (p.permission) {
      sealed = String(b.session ?? "");
      const pk = await openAppKey(env, sealed, p.connection_name);
      if (!pk || privateKeyToAccount(pk).address !== getAddress(parsePermission(p.permission).spender)) return err("invalid_request", "the app's session key does not match this authorization");
    }
    const c = await env.DB.prepare("SELECT client_name FROM oauth_clients WHERE client_id = ?").bind(p.client_id).first<any>();
    const code = withSealedKey(randomToken(24), sealed);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO connections (connection_name, agent_name, app, client_id, consent_tx, confirmed, created_at, permission) VALUES (?,?,?,?,?,0,?,?) ON CONFLICT(connection_name) DO UPDATE SET client_id = excluded.client_id, consent_tx = excluded.consent_tx, confirmed = 0, app = excluded.app, permission = excluded.permission")
        .bind(p.connection_name, agent.name, c?.client_name ?? "app", p.client_id, b.tx_hash, now(), p.permission ?? null),
      env.DB.prepare("INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, connection_name, agent_name, code_challenge, expires_at) VALUES (?,?,?,?,?,?,?)")
        .bind(await hashToken(env, code), p.client_id, p.redirect_uri, p.connection_name, agent.name, p.code_challenge, now() + 600),
      env.DB.prepare("DELETE FROM oauth_pending WHERE id = ?").bind(p.id),
    ]);
    const r = new URL(p.redirect_uri); r.searchParams.set("code", code); if (p.state) r.searchParams.set("state", p.state);
    return json({ redirect: r.toString() });
  }
  return err("invalid_request", "unknown step", 404);
}

async function issue(env: Env, client_id: string, connection: string, agentName: string, sealed: string | null) {
  const access = withSealedKey(randomToken(32), sealed), refresh = withSealedKey(randomToken(32), sealed);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tokens (token_hash, kind, client_id, connection_name, agent_name, expires_at) VALUES (?,?,?,?,?,?)").bind(await hashToken(env, access), "access", client_id, connection, agentName, now() + ACCESS_TTL),
    env.DB.prepare("INSERT INTO tokens (token_hash, kind, client_id, connection_name, agent_name, expires_at) VALUES (?,?,?,?,?,?)").bind(await hashToken(env, refresh), "refresh", client_id, connection, agentName, now() + REFRESH_TTL),
  ]);
  return json({ access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL, refresh_token: refresh, scope: SCOPES.join(" ") }, 200, { "cache-control": "no-store" });
}

export async function token(req: Request, env: Env, agent: AgentRow) {
  const f = new URLSearchParams(await req.text());
  if (f.get("grant_type") === "authorization_code") {
    const h = await hashToken(env, f.get("code") ?? "");
    const c = await env.DB.prepare("SELECT * FROM oauth_codes WHERE code_hash = ? AND agent_name = ?").bind(h, agent.name).first<any>();
    await env.DB.prepare("DELETE FROM oauth_codes WHERE code_hash = ?").bind(h).run();
    if (!c || c.expires_at < now() || c.client_id !== f.get("client_id") || (f.get("redirect_uri") && f.get("redirect_uri") !== c.redirect_uri)) return err("invalid_grant", "bad or expired code");
    if ((await sha256b64u(f.get("code_verifier") ?? "")) !== c.code_challenge) return err("invalid_grant", "PKCE verification failed");
    return issue(env, c.client_id, c.connection_name, agent.name, sealedKeyOf(f.get("code") ?? ""));
  }
  if (f.get("grant_type") === "refresh_token") {
    const h = await hashToken(env, f.get("refresh_token") ?? "");
    const t = await env.DB.prepare("SELECT * FROM tokens WHERE token_hash = ? AND kind = 'refresh' AND agent_name = ?").bind(h, agent.name).first<any>();
    if (!t || t.expires_at < now()) return err("invalid_grant", "bad refresh token");
    await env.DB.prepare("DELETE FROM tokens WHERE token_hash = ?").bind(h).run();
    return issue(env, t.client_id, t.connection_name, agent.name, sealedKeyOf(f.get("refresh_token") ?? ""));
  }
  return err("unsupported_grant_type", "authorization_code or refresh_token");
}

export interface Bearer { connection_name: string; sealed_key: string | null }

export async function bearer(req: Request, env: Env, agent: AgentRow): Promise<Bearer | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const t = await env.DB.prepare("SELECT connection_name FROM tokens WHERE token_hash = ? AND kind = 'access' AND agent_name = ? AND expires_at > ?").bind(await hashToken(env, m[1]), agent.name, now()).first<{ connection_name: string }>();
  return t && { connection_name: t.connection_name, sealed_key: sealedKeyOf(m[1]) };
}
