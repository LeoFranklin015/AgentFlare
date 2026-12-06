import PostalMime from "postal-mime";
import { emailLocalToName } from "../ens/names";
import { type Env, getAgent, log, now, randomToken } from "../env";
import { gate } from "../gate";
import { extractOtp } from "./otp";

const MAX = 10 * 1024 * 1024;
/** HTML bodies above this are dropped; the console then shows the plain text. */
const MAX_HTML = 500_000;
const strip = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();

export async function handleEmail(message: ForwardableEmailMessage, env: Env) {
  const [local, domain] = message.to.toLowerCase().split("@");
  if (domain !== env.MAIL_DOMAIN) return message.setReject("550 5.1.2 unknown domain");
  const name = emailLocalToName(local);
  const agent = name ? await getAgent(env, name) : null;
  if (!agent) return message.setReject("550 5.1.1 no such agent");
  const v = await gate(env, agent);
  if (!v.ok) { await log(env, { agent_name: agent.name, kind: "mail_in", verdict: "refused", reason: v.error }); return message.setReject("550 5.7.1 agent not live"); }
  if (message.rawSize > MAX) return message.setReject("552 5.3.4 message too large");
  const p = await PostalMime.parse(message.raw);
  const text = (p.text?.trim() || (p.html ? strip(p.html) : "")).slice(0, 200_000);
  const links = [...new Set((`${p.html ?? ""} ${text}`.match(/https?:\/\/[^\s"'<>)]+/g) ?? []))].slice(0, 50);
  const otp = extractOtp(p.subject ?? "", text);
  const id = randomToken(12), html = p.html && p.html.length <= MAX_HTML ? p.html : null;
  await env.DB.prepare("INSERT INTO messages (id, agent_name, direction, from_addr, from_name, to_addr, subject, text, html, links, otp_code, otp_confidence, msg_id, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id, agent.name, "in", p.from?.address ?? message.from, p.from?.name || null, message.to, p.subject ?? "", text, html, JSON.stringify(links), otp?.code ?? null, otp?.confidence ?? null, p.messageId ?? null, now()).run();
  await log(env, { agent_name: agent.name, kind: "mail_in", verdict: "ok", reason: otp ? "otp" : undefined });
}
