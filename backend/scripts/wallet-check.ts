// Live check of the JAW agent wallet: owner JAW account grants the agent key a capped allowance, an MCP app pays through it, the cap and the kill switch refuse.
import { Account } from "@jaw.id/core";
import { createPublicClient, createWalletClient, http, parseEther, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, sepolia } from "viem/chains";
import crypto from "node:crypto";
const NAME = process.env.NAME ?? "research.agentflare.eth", BASE = `https://${NAME.replace(/\.eth$/, "").replace(".", "--")}.leofranklin.me`, CON = "https://agentflare.leofranklin.me";
const RPC = "https://ethereum-sepolia-rpc.publicnode.com", raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim();
const owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) }), wallet = createWalletClient({ chain: sepolia, transport: http(RPC), account: owner });
// Payments run on Base Sepolia; ENS (consent, kill switch) stays on Sepolia.
const BRPC = "https://sepolia.base.org", bpub = createPublicClient({ chain: baseSepolia, transport: http(BRPC) }), bwallet = createWalletClient({ chain: baseSepolia, transport: http(BRPC), account: owner });
const j = async (r: Response) => { const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
let tok = "", token = "";
const api = async (p: string, b?: unknown, method?: string) => j(await fetch(CON + p, { method: method ?? (b ? "POST" : "GET"), headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: b ? JSON.stringify(b) : undefined }));
const post = (p: string, body: unknown) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(j);
const rpc = async (method: string, params: unknown = {}) => j(await fetch(BASE + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
const call = async (name: string, args: unknown = {}) => { const r: any = await rpc("tools/call", { name, arguments: args }); return r.result?.structuredContent ?? r; };
const sendOwnerTx = async (action: string) => { const { tx, error } = await api(`/api/agents/${NAME}/tx`, { action }); if (error) throw new Error(error); const h = await wallet.sendTransaction({ to: tx.to, data: tx.data }); await pub.waitForTransactionReceipt({ hash: h }); console.log(" ", action, h); await new Promise((r) => setTimeout(r, 14000)); };

const n = await api("/api/session/nonce", { address: owner.address });
tok = (await api("/api/session/verify", { nonce: n.nonce, signature: await owner.signMessage({ message: n.message }) })).token;
if (process.env.RESET) await api(`/api/agents/${NAME}/wallet`, undefined, "DELETE");
const agent = await api(`/api/agents/${NAME}`);
console.log("agent key", agent.agent_key, "wallet before", agent.wallet?.configured);

if (!agent.wallet?.configured) {
const jaw = await Account.fromLocalAccount({ chainId: baseSepolia.id, apiKey: process.env.JAW_API_KEY! }, owner);
if ((await bpub.getBalance({ address: jaw.address })) < parseEther("0.01")) { const h = await bwallet.sendTransaction({ to: jaw.address, value: parseEther("0.02") }); await bpub.waitForTransactionReceipt({ hash: h }); console.log("funded JAW account on Base Sepolia", h); }
const perm = await jaw.grantPermissions(Math.floor(Date.now() / 1000) + 7 * 86400, agent.agent_key, {
  calls: [{ target: "0x3232323232323232323232323232323232323232", selector: "0xe0e0e0e0" }],
  spends: [{ token: "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE", allowance: toHex(parseEther("0.005")), unit: "day", multiplier: 1 }],
}, undefined, undefined, undefined, { note: `Agentflare: ${NAME} may spend up to 0.005 ETH a day` });
console.log("JAW account", perm.account, "permission", perm.permissionId);
if ((await bpub.getBalance({ address: agent.agent_key })) < parseEther("0.001")) { const h = await bwallet.sendTransaction({ to: agent.agent_key, value: parseEther("0.003") }); await bpub.waitForTransactionReceipt({ hash: h }); console.log("gas top-up on Base Sepolia", h); }
const r = await api(`/api/agents/${NAME}/wallet`, { account: perm.account, permission_id: perm.permissionId });
if (r.error) throw new Error(r.error);
console.log("registered wallet", r.wallet.account, r.wallet.allowance_eth, "ETH per", r.wallet.period);
}

const saved = process.env.REUSE ? JSON.parse((await import("node:fs")).readFileSync(".secrets/wallet-token.json", "utf8")) : null;
if (saved) { token = saved.token; console.log("payment only:", JSON.stringify(await call("wallet_send", { to: process.env.TO ?? "hoodiehut.eth", amount_eth: "0.001", memo: "retry" }))); process.exit(0); }
const reg = await post("/register", { client_name: "Wallet check", redirect_uris: ["http://localhost:9999/cb"] });
const b64u = (b: Buffer) => b.toString("base64url"), verifier = b64u(crypto.randomBytes(32)), challenge = b64u(crypto.createHash("sha256").update(verifier).digest());
const id = new URL((await fetch(`${BASE}/authorize?response_type=code&client_id=${reg.client_id}&redirect_uri=${encodeURIComponent("http://localhost:9999/cb")}&code_challenge=${challenge}&code_challenge_method=S256&state=x`, { redirect: "manual" })).headers.get("location")!).searchParams.get("id")!;
const { message } = await post("/authorize/start", { id, address: owner.address, scopes: ["identity:read", "wallet:read", "wallet:spend"] });
const siwe = await post("/authorize/siwe", { id, signature: await owner.signMessage({ message }) });
const hash = await wallet.sendTransaction({ to: siwe.tx.to, data: siwe.tx.data });
const done = await post("/authorize/complete", { id, tx_hash: hash });
const code = new URL(done.redirect).searchParams.get("code")!;
token = (await j(await fetch(BASE + "/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: reg.client_id, redirect_uri: "http://localhost:9999/cb" }) }))).access_token;
await pub.waitForTransactionReceipt({ hash }); await new Promise((r) => setTimeout(r, 14000));
(await import("node:fs")).writeFileSync(".secrets/wallet-token.json", JSON.stringify({ token, connection: siwe.connection }), { mode: 0o600 });
console.log("connection", siwe.connection, "tools:", (await rpc("tools/list") as any).result?.tools.map((t: any) => t.name).join(","));
console.log("wallet_status:", JSON.stringify(await call("wallet_status")).slice(0, 400));
console.log("wallet_send to hoodiehut.eth:", JSON.stringify(await call("wallet_send", { to: "hoodiehut.eth", amount_eth: "0.001", memo: "hoodie tip" })));
console.log("wallet_send over cap:", JSON.stringify(await call("wallet_send", { to: owner.address, amount_eth: "0.01" })));
await sendOwnerTx("revoke_agent");
console.log("wallet_send while off:", JSON.stringify(await call("wallet_send", { to: owner.address, amount_eth: "0.001" })));
await sendOwnerTx("restore_agent");
console.log("wallet_status after:", JSON.stringify(await call("wallet_status")).slice(0, 300));
