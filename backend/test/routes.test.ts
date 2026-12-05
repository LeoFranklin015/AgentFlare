import { describe, expect, it } from "vitest";

const { default: worker } = await import("../src/index");

const stmt = { bind: () => stmt, first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) };
const env = {
  DB: { prepare: () => stmt, batch: async () => [] },
  LIMEN_DOMAIN: "leofranklin.me", MAIL_DOMAIN: "agents.leofranklin.me", CONSOLE_HOST: "agentflare.leofranklin.me", LEGACY_CONSOLE_HOST: "limen.leofranklin.me",
  TOKEN_PEPPER: "pepper",
  ASSETS: { fetch: async () => new Response("<!doctype html><title>Agentflare</title>", { headers: { "content-type": "text/html" } }) },
} as any;
const call = (url: string, init?: RequestInit) => worker.fetch(new Request(url, init), env, {} as any);
const C = "https://agentflare.leofranklin.me";

describe("console host", () => {
  it("serves the web console on any non-API path", async () => {
    for (const p of ["/", "/agents/x.agentflare.eth"]) {
      const r = await call(C + p);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toContain("text/html");
    }
  });
  it("answers CORS preflight", async () => expect((await call(C + "/api/agents", { method: "OPTIONS" })).status).toBe(204));
  it("serves the public JAW scope", async () => expect((await call(C + "/api/jaw/scope")).status).toBe(200));
  it("validates the sign-in nonce request", async () => {
    const r = await call(C + "/api/session/nonce", { method: "POST", body: "{}" });
    expect(r.status).toBe(400);
  });
  it("needs a session for owner routes", async () => {
    for (const [m, p] of [["GET", "/api/agents"], ["GET", "/api/zones"], ["GET", "/api/names/check?name=a.agentflare.eth"], ["POST", "/api/agents/prepare"], ["GET", "/api/agents/a.agentflare.eth"], ["GET", "/api/agents/a.agentflare.eth/messages"], ["GET", "/api/nope"]]) {
      const r = await call(C + p, { method: m, headers: { authorization: "Bearer x" } });
      expect([m, p, r.status]).toEqual([m, p, 401]);
    }
  });
  it("redirects the legacy console host", async () => {
    const r = await call("https://limen.leofranklin.me/a?b=1");
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe(C + "/a?b=1");
  });
});

describe("agent host", () => {
  const A = "https://research--agentflare.leofranklin.me";
  it("answers CORS preflight", async () => {
    const r = await call(A + "/mcp", { method: "OPTIONS" });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-headers")).toContain("mcp-session-id");
  });
  it("refuses a name that is not an agent", async () => {
    const r = await call(A + "/mcp", { method: "POST" });
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ error: "not_found" });
  });
});
