import { hostToName, nameToEmailLocal } from "../../../packages/ens/names";
import { type Env, getAgent, json } from "./env";
import { api } from "./api";
import { consoleHtml } from "./console";
import { handleEmail } from "./mail/inbound";
import { handleMcp } from "./mcp";
import { authServerMetadata, authorize, bearer, consentApi, protectedResource, register, token } from "./oauth";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "authorization,content-type,mcp-protocol-version,mcp-session-id", "access-control-expose-headers": "www-authenticate,mcp-session-id" };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (env.LEGACY_CONSOLE_HOST && url.hostname === env.LEGACY_CONSOLE_HOST) return Response.redirect(`https://${env.CONSOLE_HOST}${url.pathname}${url.search}`, 301);
    if (url.hostname === env.CONSOLE_HOST) {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (url.pathname.startsWith("/api/")) return api(req, env, url.pathname);
      return new Response(consoleHtml(env.REOWN_PROJECT_ID, env.JAW_API_KEY), { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    const name = hostToName(url.hostname, env.LIMEN_DOMAIN);
    if (!name) return fetch(req); // not an agent host (apex, www, ...): pass through to origin
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const agent = await getAgent(env, name);
    if (!agent) return json({ error: "not_found", message: `${name} is not a Agentflare agent` }, 404);
    const p = url.pathname, origin = url.origin;
    if (p.startsWith("/.well-known/oauth-protected-resource")) return protectedResource(origin);
    if (p.startsWith("/.well-known/oauth-authorization-server") || p.startsWith("/.well-known/openid-configuration")) return authServerMetadata(origin);
    if (p === "/.well-known/agent-card.json") return json({ name: agent.name, mcp: `${origin}/mcp`, email: `${nameToEmailLocal(agent.name)}@${env.MAIL_DOMAIN}`, accounts: [{ chainId: 11155111, account: agent.agent_key_address }] });
    if (p === "/register" && req.method === "POST") return register(req, env);
    if (p === "/authorize" && req.method === "GET") return authorize(req, env, agent);
    if (p.startsWith("/authorize/") && req.method === "POST") return consentApi(req, env, agent, p.slice("/authorize/".length));
    if (p === "/token" && req.method === "POST") return token(req, env, agent);
    if (p === "/mcp") {
      const conn = await bearer(req, env, agent);
      if (!conn) return json({ error: "invalid_token" }, 401, { ...CORS, "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` });
      const r = await handleMcp(req, env, agent, conn);
      const h = new Headers(r.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v);
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (p === "/") return json({ agent: agent.name, mcp: `${origin}/mcp`, email: `${nameToEmailLocal(agent.name)}@${env.MAIL_DOMAIN}` });
    return json({ error: "not_found" }, 404);
  },
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    await handleEmail(message, env);
  },
} satisfies ExportedHandler<Env>;
