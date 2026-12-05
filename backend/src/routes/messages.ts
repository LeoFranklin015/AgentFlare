import { type Context, Hono } from "hono";
import { type AppEnv } from "../types";
import { json, log, now } from "../env";
import { gate } from "../gate";
import { SendError, sendAsAgent } from "../mail/outbound";
import { ownAgent } from "../services/agents";

const BASE = "/api/agents/:name{[a-z0-9.-]+\\.eth}/messages";
const ID = `${BASE}/:id{[A-Za-z0-9_-]+}`;
const agentOf = (c: Context<AppEnv>) => ownAgent(c.env, c.get("addr"), c.req.param("name")!);
const notYours = () => json({ error: "not your agent" }, 404);

/** An agent's mailbox in the console: list and search, send as the agent, read, mark unread and delete. */
export const messageRoutes = new Hono<AppEnv>()
  .get(BASE, async (c) => {
    const a = await agentOf(c), env = c.env;
    if (!a) return notYours();
    const folder = c.req.query("folder") === "sent" ? "out" : "in", q = (c.req.query("q") ?? "").trim().toLowerCase();
    const like = `%${q.replace(/[%_]/g, "")}%`;
    const r = await env.DB.prepare("SELECT id, direction, from_addr, from_name, to_addr, subject, substr(text, 1, 160) snippet, otp_code, read_at, received_at FROM messages WHERE agent_name = ? AND direction = ? AND (? = '' OR lower(subject) LIKE ? OR lower(from_addr) LIKE ? OR lower(to_addr) LIKE ? OR lower(text) LIKE ?) ORDER BY received_at DESC LIMIT 100")
      .bind(a.name, folder, q, like, like, like, like).all<any>();
    const n = await env.DB.prepare("SELECT SUM(direction = 'in' AND read_at IS NULL) unread, SUM(direction = 'in') inbox, SUM(direction = 'out') sent FROM messages WHERE agent_name = ?").bind(a.name).first<any>();
    return json({ messages: r.results, counts: { unread: n?.unread ?? 0, inbox: n?.inbox ?? 0, sent: n?.sent ?? 0 } });
  })
  .post(BASE, async (c) => {
    const a = await agentOf(c), env = c.env;
    if (!a) return notYours();
    const b = (await c.req.json().catch(() => ({}))) as any;
    const v = await gate(env, a);
    if (!v.ok) { await log(env, { agent_name: a.name, kind: "mail_out", tool: "console", verdict: "refused", reason: v.error }); return json({ error: "Agent is off: turn it on to send mail" }, 409); }
    if (!String(b.to ?? "").trim() || !String(b.subject ?? "").trim()) return json({ error: "To and subject are required" }, 400);
    try {
      const r = await sendAsAgent(env, a, { to: String(b.to), subject: String(b.subject), body: String(b.body ?? ""), replyTo: b.reply_to ? String(b.reply_to) : undefined });
      await log(env, { agent_name: a.name, kind: "mail_out", tool: "console", verdict: "ok" });
      return json(r);
    } catch (e: any) { return json({ error: e.message }, e instanceof SendError && e.code === "not_found" ? 400 : 502); }
  })
  .delete(ID, async (c) => {
    const a = await agentOf(c);
    if (!a) return notYours();
    await c.env.DB.prepare("DELETE FROM messages WHERE agent_name = ? AND id = ?").bind(a.name, c.req.param("id")).run();
    return json({ ok: true });
  })
  .patch(ID, async (c) => {
    const a = await agentOf(c), id = c.req.param("id");
    if (!a) return notYours();
    if (!(await c.env.DB.prepare("SELECT 1 FROM messages WHERE agent_name = ? AND id = ?").bind(a.name, id).first())) return json({ error: "not_found" }, 404);
    const b = (await c.req.json().catch(() => ({}))) as any;
    await c.env.DB.prepare("UPDATE messages SET read_at = ? WHERE id = ?").bind(b.unread ? null : now(), id).run();
    return json({ ok: true });
  })
  .get(ID, async (c) => {
    const a = await agentOf(c), id = c.req.param("id"), env = c.env;
    if (!a) return notYours();
    const msg = await env.DB.prepare("SELECT * FROM messages WHERE agent_name = ? AND id = ?").bind(a.name, id).first<any>();
    if (!msg) return json({ error: "not_found" }, 404);
    if (!msg.read_at) await env.DB.prepare("UPDATE messages SET read_at = ? WHERE id = ?").bind(now(), id).run();
    const { text, links, otp_code, otp_confidence, msg_id, ...rest } = msg;
    return json({ ...rest, text, links: JSON.parse(links ?? "[]"), otp: otp_code ? { code: otp_code, confidence: otp_confidence } : null });
  });
