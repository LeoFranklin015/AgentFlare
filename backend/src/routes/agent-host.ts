import { Hono } from "hono";
import { hostToName, nameToEmailLocal } from "../ens/names";
import { getAgent, json } from "../env";
import { agentCard, agentRegistration, handleMcp } from "../mcp";
import { authServerMetadata, authorize, bearer, consentApi, protectedResource, register, token } from "../oauth";
import { type AppEnv } from "../types";

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "authorization,content-type,mcp-protocol-version,mcp-session-id",
  "access-control-expose-headers": "www-authenticate,mcp-session-id",
};

/** An agent's own host (`<label>--<parent>.<domain>`): OAuth for MCP clients, the MCP endpoint and the agent card. */
export const agentHost = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    if (c.req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const name = hostToName(new URL(c.req.url).hostname, c.env.LIMEN_DOMAIN)!;
    const agent = await getAgent(c.env, name);
    if (!agent) return json({ error: "not_found", message: `${name} is not a Agentflare agent` }, 404);
    c.set("agent", agent);
    await next();
  })
  .all("/.well-known/oauth-protected-resource/*", (c) => protectedResource(new URL(c.req.url).origin))
  .all("/.well-known/oauth-protected-resource", (c) => protectedResource(new URL(c.req.url).origin))
  .all("/.well-known/oauth-authorization-server/*", (c) => authServerMetadata(new URL(c.req.url).origin))
  .all("/.well-known/oauth-authorization-server", (c) => authServerMetadata(new URL(c.req.url).origin))
  .all("/.well-known/openid-configuration/*", (c) => authServerMetadata(new URL(c.req.url).origin))
  .all("/.well-known/openid-configuration", (c) => authServerMetadata(new URL(c.req.url).origin))
  .all("/.well-known/agent-card.json", (c) => agentCard(c.env, c.get("agent")))
  .all("/.well-known/agent-registration.json", (c) => agentRegistration(c.env, c.get("agent")))
  .get("/api/config", (c) => json({ jaw_api_key: c.env.JAW_API_KEY ?? "", jaw_keys_url: c.env.JAW_KEYS_URL ?? "" }, 200, CORS))
  .get("/connect/*", (c) => c.env.ASSETS.fetch(c.req.raw))
  .get("/_next/*", (c) => c.env.ASSETS.fetch(c.req.raw))
  .get("/favicon.ico", (c) => c.env.ASSETS.fetch(c.req.raw))
  .post("/register", (c) => register(c.req.raw, c.env))
  .get("/authorize", (c) => authorize(c.req.raw, c.env, c.get("agent")))
  .post("/authorize/:rest{.+}", (c) => consentApi(c.req.raw, c.env, c.get("agent"), c.req.param("rest")))
  .post("/token", (c) => token(c.req.raw, c.env, c.get("agent")))
  .all("/mcp", async (c) => {
    const agent = c.get("agent"), origin = new URL(c.req.url).origin;
    const conn = await bearer(c.req.raw, c.env, agent);
    if (!conn) return json({ error: "invalid_token" }, 401, { ...CORS, "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` });
    const r = await handleMcp(c.req.raw, c.env, agent, conn);
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  })
  .all("/", (c) => {
    const agent = c.get("agent"), origin = new URL(c.req.url).origin;
    return json({ agent: agent.name, mcp: `${origin}/mcp`, email: `${nameToEmailLocal(agent.name)}@${c.env.MAIL_DOMAIN}` });
  })
  .all("*", () => json({ error: "not_found" }, 404));
