// Live check of name import with operator delegation: owner grants operator roles on limenlabs.eth's
// subregistry, the operator imports the name and can prepare an agent, then the owner revokes.
import { createWalletClient, http, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { makeClient } from "../src/ens/index";
const B = process.env.CONSOLE_URL ?? "https://agentflare.leofranklin.me", RPC = "https://ethereum-sepolia-rpc.publicnode.com", NAME = "limenlabs.eth";
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const op = privateKeyToAccount(generatePrivateKey()), pc = makeClient(RPC), wc = createWalletClient({ account: owner, chain: sepolia, transport: http(RPC) });
const post = async (p: string, b: unknown, t?: string) => { const r = await fetch(B + p, { method: "POST", headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json() as any) }; };
const login = async (a: PrivateKeyAccount) => { const n = await post("/api/session/nonce", { address: a.address }); return (await post("/api/session/verify", { nonce: n.nonce, signature: await a.signMessage({ message: n.message }) })).token as string; };
const send = async (tx: any) => { const h = await wc.sendTransaction({ to: tx.to, data: tx.data }); await pc.waitForTransactionReceipt({ hash: h }); return h; };
const [to, tp] = [await login(owner), await login(op)];
console.log("owner inspect:", JSON.stringify(await post("/api/zones/inspect", { name: NAME }, to)));
console.log("operator inspect before:", JSON.stringify(await post("/api/zones/inspect", { name: NAME }, tp)));
console.log("operator import before (expect 403):", JSON.stringify(await post("/api/zones", { name: NAME }, tp)));
console.log("operator tries to grant (expect 403):", (await post("/api/zones/operator", { name: NAME, operator: owner.address }, tp)).status);
const g = await post("/api/zones/operator", { name: NAME, operator: op.address }, to);
console.log("grant tx:", await send(g.tx));
console.log("owner import with operator:", JSON.stringify(await post("/api/zones", { name: NAME, operator: op.address }, to)));
console.log("operator inspect after:", JSON.stringify(await post("/api/zones/inspect", { name: NAME }, tp)));
const z = await fetch(`${B}/api/zones`, { headers: { authorization: `Bearer ${tp}` } }).then((r) => r.json()) as any;
console.log("operator zones:", JSON.stringify(z).slice(0, 200));
const prep = await post("/api/agents/prepare", { parent: NAME, label: `op${Date.now() % 100000}` }, tp);
console.log("operator prepare:", prep.status, prep.error ?? prep.txs?.map((t: any) => t.label).join(" | "));
const r = await post("/api/zones/operator", { name: NAME, operator: op.address, revoke: true }, to);
console.log("revoke tx:", await send(r.tx));
console.log("operator inspect after revoke:", JSON.stringify(await post("/api/zones/inspect", { name: NAME }, tp)));
