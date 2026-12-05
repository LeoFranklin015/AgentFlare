import type { AgentRow, Env } from "./env";

/** Hono context of the Worker: its bindings, the signed-in owner on console routes, and the agent on agent hosts. */
export type AppEnv = { Bindings: Env; Variables: { addr: string; agent: AgentRow } };
