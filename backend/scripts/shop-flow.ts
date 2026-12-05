// Agent flow without Claude: shop MCP signup -> Agentflare inbox_wait_for_otp -> verify -> order -> confirmation mail.
import fs from "node:fs";
const LIMEN = "https://research--agentflare.leofranklin.me/mcp", SHOP = "https://shop.leofranklin.me/mcp";
const { token } = JSON.parse(fs.readFileSync(".secrets/e2e-token.json", "utf8"));
const call = async (url: string, name: string, args: unknown, auth?: string) => { const r: any = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json(); return r.result?.structuredContent ?? r.result; };
const me = await call(LIMEN, "identity_whoami", {}, token); console.log("agent email:", me.email);
console.log("signup:", await call(SHOP, "shop_signup", { email: me.email }));
const otp = await call(LIMEN, "inbox_wait_for_otp", { from: "shop@", timeout_s: 90 }, token); console.log("otp:", otp);
console.log("verify:", await call(SHOP, "shop_verify", { email: me.email, code: otp.code }));
console.log("order:", await call(SHOP, "shop_order", { email: me.email, item: "hoodie", size: "L" }));
await new Promise((r) => setTimeout(r, 15000));
console.log("inbox:", (await call(LIMEN, "inbox_list", { limit: 3 }, token)).messages.map((m: any) => m.subject));
