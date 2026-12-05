import { nameToEmailLocal } from "../../../../packages/ens/names";
import { resolveTexts } from "../../../../packages/ens/index";
import { type AgentRow, type Env, now, randomToken } from "../env";
import { client } from "../gate";

/** Single send path; Resend on Workers Free (Cloudflare send_email only reaches verified addresses there). */
export async function sendMail(env: Env, m: { from: string; to: string; subject: string; text: string; headers?: Record<string, string> }): Promise<{ id: string }> {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, text: m.text, headers: m.headers }) });
  const body = (await r.json().catch(() => ({}))) as any;
  if (!r.ok) throw new Error(`resend ${r.status}: ${body?.message ?? "error"}`);
  return { id: body.id };
}

export class SendError extends Error { constructor(public code: "not_found" | "upstream_error", msg: string) { super(msg); } }

/** Sends as the agent (recipient may be an ENS name with an email record), threads replies, stores the sent copy. */
export async function sendAsAgent(env: Env, agent: AgentRow, a: { to: string; subject: string; body: string; replyTo?: string }) {
  const email = `${nameToEmailLocal(agent.name)}@${env.MAIL_DOMAIN}`;
  let to = a.to.trim();
  if (to.endsWith(".eth") && !to.includes("@")) {
    const t = await resolveTexts(client(env), to.toLowerCase(), ["email"], env.UNIVERSAL_RESOLVER);
    if (!t.email) throw new SendError("not_found", `${to} has no email record`);
    to = t.email;
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new SendError("not_found", "invalid recipient");
  const subject = a.subject.slice(0, 300), text = a.body.slice(0, 50_000);
  const parent = a.replyTo ? await env.DB.prepare("SELECT msg_id FROM messages WHERE agent_name = ? AND id = ?").bind(agent.name, a.replyTo).first<{ msg_id: string | null }>() : null;
  const headers = parent?.msg_id ? { "In-Reply-To": parent.msg_id, References: parent.msg_id } : undefined;
  const r = await sendMail(env, { from: `${agent.name} <${email}>`, to, subject, text, headers }).catch((e) => { throw new SendError("upstream_error", String(e.message)); });
  const id = randomToken(12);
  await env.DB.prepare("INSERT INTO messages (id, agent_name, direction, from_addr, to_addr, subject, text, links, read_at, in_reply_to, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id, agent.name, "out", email, to, subject, text, "[]", now(), a.replyTo ?? null, now()).run();
  return { message_id: id, provider_id: r.id, to };
}
