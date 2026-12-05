import type { Env } from "../env";
/** Single send path; Resend on Workers Free (Cloudflare send_email only reaches verified addresses there). */
export async function sendMail(env: Env, m: { from: string; to: string; subject: string; text: string }): Promise<{ id: string }> {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, text: m.text }) });
  const body = (await r.json().catch(() => ({}))) as any;
  if (!r.ok) throw new Error(`resend ${r.status}: ${body?.message ?? "error"}`);
  return { id: body.id };
}
