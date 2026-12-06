// Drives the console's create-agent API with the owner key (what the console does through the browser wallet).
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
const B = process.env.CONSOLE_URL ?? "https://agentflare.leofranklin.me", RPC = "https://ethereum-sepolia-rpc.publicnode.com", raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim();
const o = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) }), wallet = createWalletClient({ chain: sepolia, transport: http(RPC), account: o });
let tok = "";
const post = async (p: string, b: unknown) => { const r = await fetch(B + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json() as any) }; };
const n = await post("/api/session/nonce", { address: o.address });
tok = (await post("/api/session/verify", { nonce: n.nonce, signature: await o.signMessage({ message: n.message }) })).token;
const label = process.env.LABEL ?? "scout";
const prep = await post("/api/agents/prepare", { parent: process.env.PARENT ?? "agentflare.eth", label, context: process.env.CONTEXT ?? "Scout agent created from the Agentflare console", lease_days: Number(process.env.LEASE_DAYS ?? 30) });
console.log("prepare:", prep.status, prep.error ?? `${prep.name} resolver=${prep.resolver} txs=${prep.txs?.length}`);
if (!prep.txs) process.exit(1);
for (const t of [...prep.txs, ...(prep.followup ?? [])]) { const h = await wallet.sendTransaction({ to: t.to, data: t.data }); const rc = await pub.waitForTransactionReceipt({ hash: h }); console.log(`  ${rc.status} ${t.label} ${h}`); }
for (let i = 0; i < 8; i++) { const c = await post("/api/agents/confirm", { name: prep.name }); if (c.status === 200) { console.log("confirm:", c); break; } console.log("confirm wait:", c.error); await new Promise((r) => setTimeout(r, 6000)); }
console.log("agents:", JSON.stringify((await (await fetch(B + "/api/agents", { headers: { authorization: `Bearer ${tok}` } })).json() as any).agents.map((a: any) => [a.name, a.live])));
