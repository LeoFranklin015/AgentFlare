// Live check of AgentflareRegistrar mechanics on an agent through the console API: lease, guardian brake, owner-only restore, renew.
import { createPublicClient, createWalletClient, http, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { registrarFor, splitName } from "../src/ens/registrar";
const B = process.env.CONSOLE_URL ?? "https://agentflare.leofranklin.me", RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com", raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim();
const NAME = process.env.NAME ?? "sentinel.agentflare.eth", { label, parent } = splitName(NAME), reg = registrarFor(parent)!;
const o = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex), g = privateKeyToAccount(generatePrivateKey());
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) }), ow = createWalletClient({ chain: sepolia, transport: http(RPC), account: o }), gw = createWalletClient({ chain: sepolia, transport: http(RPC), account: g });
let tok = "";
const api = async (p: string, b?: unknown) => (await (await fetch(B + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: b ? JSON.stringify(b) : undefined })).json()) as any;
const n = await api("/api/session/nonce", { address: o.address });
tok = (await api("/api/session/verify", { nonce: n.nonce, signature: await o.signMessage({ message: n.message }) })).token;
const view = async (tag: string) => { await new Promise((r) => setTimeout(r, 13000)); const a = await api(`/api/agents/${NAME}`); console.log(tag, { live: a.live, expiry: a.lease && new Date(a.lease.expiry * 1000).toISOString(), guardians: a.lease?.guardians, accountsVerified: a.accounts?.filter((x: any) => x.verified).length }); return a; };
const send = async (action: string, extra = {}) => { const { tx, error } = await api(`/api/agents/${NAME}/tx`, { action, ...extra }); if (error) throw new Error(error); const h = await ow.sendTransaction({ to: tx.to, data: tx.data }); console.log(" ", action, "->", tx.to, (await pub.waitForTransactionReceipt({ hash: h })).status, h); };
await view("start");
await send("set_guardian", { guardian: g.address, enabled: true });
await pub.waitForTransactionReceipt({ hash: await ow.sendTransaction({ to: g.address, value: parseEther("0.003") }) });
const h = await gw.writeContract({ address: reg.address, abi: reg.abi, functionName: "switchOff", args: [label] });
console.log("  guardian switchOff", (await pub.waitForTransactionReceipt({ hash: h })).status, h);
await view("after guardian switchOff");
const mail = await fetch(`https://${NAME.replace(".", "--").replace(/\.eth$/, "")}.leofranklin.me/mcp`, { method: "POST" }).then((r) => r.status);
console.log("  MCP (unauthenticated) status", mail);
try { await pub.simulateContract({ address: reg.address, abi: reg.abi, functionName: "switchOn", args: [label], account: g }); console.log("  guardian switchOn: UNEXPECTEDLY allowed"); } catch (e: any) { console.log("  guardian switchOn refused:", e.shortMessage?.split("\n")[0] ?? e.message.slice(0, 80)); }
await send("restore_agent");
await send("renew", { days: 7 });
await view("after owner restore + renew 7d");
