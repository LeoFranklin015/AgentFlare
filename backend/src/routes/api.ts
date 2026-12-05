import { Hono, type MiddlewareHandler } from "hono";
import { json } from "../env";
import { session } from "../services/session";
import { type AppEnv } from "../types";
import { agentRoutes } from "./agents";
import { sessionRoutes } from "./session";
import { zoneRoutes } from "./zones";

const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const addr = await session(c.req.raw, c.env);
  if (!addr) return json({ error: "sign in required" }, 401);
  c.set("addr", addr);
  await next();
};

/** The console API: sign-in routes are public, everything after them needs a console session. */
export const api = new Hono<AppEnv>()
  .route("/", sessionRoutes)
  .use("/api/*", requireSession)
  .route("/", agentRoutes)
  .route("/", zoneRoutes)
  .all("/api/*", () => json({ error: "not_found" }, 404));
