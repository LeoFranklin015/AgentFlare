// Fictional demo shop. Usable by humans (web form) and by agents (authless MCP at /mcp).
interface Env { DB: D1Database; RESEND_API_KEY: string; FROM: string }
const CATALOG = [{ id: "hoodie", name: "Agentflare Hoodie", price: "0.00 (demo)" }, { id: "mug", name: "ENS Mug", price: "0.00 (demo)" }];
const now = () => Math.floor(Date.now() / 1000);
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,authorization,mcp-protocol-version", "access-control-allow-methods": "GET,POST,OPTIONS" } });
const validEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

async function mail(env: Env, to: string, subject: string, text: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: env.FROM, to: [to], subject, text }) });
  if (!r.ok) throw new Error(`mail failed (${r.status})`);
}
async function signup(env: Env, email: string) {
  email = email.trim().toLowerCase();
  if (!validEmail(email)) throw new Error("invalid email");
  const otp = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  await env.DB.prepare("INSERT INTO users (email, otp, otp_expires, created_at) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET otp = excluded.otp, otp_expires = excluded.otp_expires").bind(email, otp, now() + 600, now()).run();
  await mail(env, email, "Your Hoodie Hut verification code", `Your verification code is ${otp}. It expires in 10 minutes.\n\nHoodie Hut is a fictional demo shop.`);
  return { status: "otp_sent", email, note: "A 6-digit code was emailed. Call verify with it." };
}
async function verify(env: Env, email: string, code: string) {
  email = email.trim().toLowerCase();
  const u = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<any>();
  if (!u || u.otp !== String(code).trim() || u.otp_expires < now()) throw new Error("wrong or expired code");
  await env.DB.prepare("UPDATE users SET verified = 1, otp = NULL WHERE email = ?").bind(email).run();
  return { status: "verified", email };
}
async function order(env: Env, email: string, item: string, size?: string) {
  email = email.trim().toLowerCase();
  const u = await env.DB.prepare("SELECT verified FROM users WHERE email = ?").bind(email).first<any>();
  if (!u?.verified) throw new Error("sign up and verify first");
  const p = CATALOG.find((c) => c.id === item);
  if (!p) throw new Error(`unknown item; choose one of ${CATALOG.map((c) => c.id).join(", ")}`);
  const id = `HH-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  await env.DB.prepare("INSERT INTO orders (id, email, item, size, created_at) VALUES (?,?,?,?,?)").bind(id, email, p.id, size ?? null, now()).run();
  await mail(env, email, `Order ${id} confirmed`, `Thanks! Order ${id}: 1 x ${p.name}${size ? ` (size ${size})` : ""}. Nothing will ship: Hoodie Hut is a fictional demo shop.`);
  return { status: "ordered", order_id: id, item: p.name, size: size ?? null, confirmation: "emailed" };
}

const tools = [
  { name: "shop_catalog", description: "List items in the Hoodie Hut demo shop.", inputSchema: { type: "object", properties: {} } },
  { name: "shop_signup", description: "Create an account with an email address. The shop emails a 6-digit verification code.", inputSchema: { type: "object", properties: { email: { type: "string" } }, required: ["email"] } },
  { name: "shop_verify", description: "Finish signup with the emailed code.", inputSchema: { type: "object", properties: { email: { type: "string" }, code: { type: "string" } }, required: ["email", "code"] } },
  { name: "shop_order", description: "Place an order (verified accounts only). A confirmation email is sent.", inputSchema: { type: "object", properties: { email: { type: "string" }, item: { type: "string", enum: CATALOG.map((c) => c.id) }, size: { type: "string" } }, required: ["email", "item"] } },
];
async function mcp(req: Request, env: Env) {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const m = (await req.json().catch(() => null)) as any;
  const reply = (result: unknown) => json({ jsonrpc: "2.0", id: m.id, result });
  if (!m) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid" } }, 400);
  if (m.method === "initialize") return reply({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "hoodie-hut-demo", version: "0.1.0" } });
  if (m.method === "tools/list") return reply({ tools });
  if (m.method === "ping") return reply({});
  if (m.method === "tools/call") {
    const a = m.params?.arguments ?? {};
    try {
      const out = m.params?.name === "shop_catalog" ? { items: CATALOG } : m.params?.name === "shop_signup" ? await signup(env, a.email) : m.params?.name === "shop_verify" ? await verify(env, a.email, a.code) : m.params?.name === "shop_order" ? await order(env, a.email, a.item, a.size) : null;
      if (!out) throw new Error("unknown tool");
      return reply({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
    } catch (e: any) { return reply({ isError: true, content: [{ type: "text", text: e.message }] }); }
  }
  if (String(m.method).startsWith("notifications/")) return new Response(null, { status: 202 });
  return json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "method not found" } });
}

const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hoodie Hut (demo)</title>
<style>body{font:15px/1.5 Georgia,serif;background:#fbf7f0;color:#2a2118;max-width:560px;margin:40px auto;padding:0 20px}h1{font-size:30px;margin:0}.tag{font:12px ui-monospace,monospace;background:#2a2118;color:#fbf7f0;padding:2px 6px;border-radius:3px}
form{margin:18px 0;padding:16px;border:1px solid #e3d8c6;border-radius:6px;background:#fff}input,select,button{font:inherit;padding:7px 9px;margin:4px 4px 4px 0;border:1px solid #cdbfa8;border-radius:4px}button{background:#2a2118;color:#fff;border:0;cursor:pointer}#out{font:13px ui-monospace,monospace;white-space:pre-wrap}</style></head><body>
<h1>Hoodie Hut</h1><p><span class="tag">FICTIONAL DEMO</span> Nothing ships, nothing is charged. Agents can use the MCP endpoint <code>/mcp</code>.</p>
<form data-a="signup"><b>1. Sign up</b><br><input name="email" placeholder="you@example.com" size="34"><button>Email me a code</button></form>
<form data-a="verify"><b>2. Verify</b><br><input name="email" placeholder="email" size="22"><input name="code" placeholder="123456" size="8"><button>Verify</button></form>
<form data-a="order"><b>3. Order</b><br><input name="email" placeholder="email" size="22"><select name="item"><option value="hoodie">Agentflare Hoodie</option><option value="mug">ENS Mug</option></select><select name="size"><option>M</option><option>L</option><option>S</option></select><button>Place order</button></form>
<div id="out"></div><script>document.querySelectorAll('form').forEach(f=>f.onsubmit=async e=>{e.preventDefault();const r=await fetch('/api/'+f.dataset.a,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});document.getElementById('out').textContent=JSON.stringify(await r.json(),null,2)})</script></body></html>`;

export default {
  async fetch(req: Request, env: Env) {
    const u = new URL(req.url);
    if (req.method === "OPTIONS") return json({});
    if (u.pathname === "/mcp") return mcp(req, env);
    if (u.pathname.startsWith("/api/") && req.method === "POST") {
      const b = (await req.json().catch(() => ({}))) as any;
      try {
        const a = u.pathname.slice(5);
        return json(a === "signup" ? await signup(env, b.email ?? "") : a === "verify" ? await verify(env, b.email ?? "", b.code ?? "") : a === "order" ? await order(env, b.email ?? "", b.item ?? "", b.size) : { error: "not found" });
      } catch (e: any) { return json({ error: e.message }, 400); }
    }
    return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
} satisfies ExportedHandler<Env>;
