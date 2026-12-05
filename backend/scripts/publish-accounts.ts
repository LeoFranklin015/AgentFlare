// Backfills ENSIP-28 agent-key proofs through the console API (owner signs; Agentflare signs the consent with the agent key).
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
const B = process.env.CONSOLE_URL ?? "https://agentflare.leofranklin.me", RPC = "https://ethereum-sepolia-rpc.publicnode.com", raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim();
const o = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) }), wallet = createWalletClient({ chain: sepolia, transport: http(RPC), account: o });
const req = async (m: string, p: string, b?: unknown, t?: string) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, ...(await r.json() as any) }; };
const n = await req("POST", "/api/session/nonce", { address: o.address });
const { token } = await req("POST", "/api/session/verify", { nonce: n.nonce, signature: await o.signMessage({ message: n.message }) });
const names = process.argv.slice(2).length ? process.argv.slice(2) : (await req("GET", "/api/agents", undefined, token)).agents.map((a: any) => a.name);
for (const name of names) {
  const before = await req("GET", `/api/agents/${name}`, undefined, token);
  if (before.accounts?.some((x: any) => x.verified)) { console.log(name, "already verified"); continue; }
  const { tx } = await req("POST", `/api/agents/${name}/tx`, { action: "publish_accounts" }, token);
  for (let i = 0; ; i++) { try { const h = await wallet.sendTransaction({ to: tx.to, data: tx.data }); const rc = await pub.waitForTransactionReceipt({ hash: h }); console.log(name, rc.status, h); break; } catch (e: any) { if (i > 2) throw e; await new Promise((r) => setTimeout(r, 5000)); } }
  await new Promise((r) => setTimeout(r, 4000));
  console.log(name, JSON.stringify((await req("GET", `/api/agents/${name}`, undefined, token)).accounts));
}
