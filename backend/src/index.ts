import { Hono } from "hono";
import { hostToName } from "./ens/names";
import { type Env } from "./env";
import { consoleHtml } from "./console";
import { handleEmail } from "./mail/inbound";
import { CORS, agentHost } from "./routes/agent-host";
import { api } from "./routes/api";
import { type AppEnv } from "./types";

/** The owner console host: its API, and the console page for every other path. */
const consoleHost = new Hono<AppEnv>()
  .options("*", () => new Response(null, { status: 204, headers: CORS }))
  .route("/", api)
  .get("*", (c) => c.html(consoleHtml(c.env.REOWN_PROJECT_ID, c.env.JAW_API_KEY)));

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (env.LEGACY_CONSOLE_HOST && url.hostname === env.LEGACY_CONSOLE_HOST) return Response.redirect(`https://${env.CONSOLE_HOST}${url.pathname}${url.search}`, 301);
    if (url.hostname === env.CONSOLE_HOST) return consoleHost.fetch(req, env, ctx);
    if (!hostToName(url.hostname, env.LIMEN_DOMAIN)) return fetch(req);
    return agentHost.fetch(req, env, ctx);
  },
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    await handleEmail(message, env);
  },
} satisfies ExportedHandler<Env>;
