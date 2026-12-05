import { getPermissionFromRelay } from "@jaw.id/core";
import { createPublicClient, createWalletClient, formatEther, getAddress, http, isAddress, parseEther, type Address, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { relayPermissionToPermission } from "../../../node_modules/@jaw.id/core/dist/rpc/permissions.js";
import { buildPermissionManagerCall } from "../../../node_modules/@jaw.id/core/dist/account/smartAccount.js";
import { privateKeyToAccount } from "viem/accounts";
import { resolveAddr } from "../../../packages/ens/index";
import { type AgentRow, type Env, decryptKey, now } from "./env";
import { client } from "./gate";

// Workers reject RequestInit.cache values other than no-store/no-cache; the JAW SDK's HTTP client sets "default".
const stripCache = <T extends RequestInit | undefined>(init: T): T => { if (init && "cache" in init) { const { cache, ...rest } = init as RequestInit; return rest as T; } return init; };
const BaseRequest = globalThis.Request, baseFetch = globalThis.fetch;
globalThis.Request = class extends BaseRequest { constructor(input: RequestInfo | URL, init?: RequestInit) { super(input, stripCache(init)); } } as typeof Request;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => baseFetch(input, stripCache(init))) as typeof fetch;

/** Payments run on Base Sepolia (JAW's bundler is reliable there); identity and the edge gate stay on Sepolia ENS. */
export const CHAIN = baseSepolia.id;
export const EXPLORER = "https://sepolia.basescan.org";
const payClient = (env: Env) => createPublicClient({ chain: baseSepolia, transport: http(env.WALLET_RPC_URL) });

/**
 * Sign-in signature check for EOAs and smart accounts. Smart accounts (JAW) sign with ERC-1271, wrapped in ERC-6492
 * while undeployed, and that wrapper only validates on the chain the account signed for: Sepolia (ENS) or the
 * wallet chain (Base Sepolia).
 */
export async function verifySignature(env: Env, address: `0x${string}`, message: string, signature: `0x${string}`): Promise<boolean> {
  for (const c of [client(env), payClient(env)]) {
    if (await c.verifyMessage({ address, message, signature }).catch(() => false)) return true;
  }
  return false;
}
export const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
export interface WalletRow { agent_name: string; account: Address; permission_id: Hex; allowance_wei: string; unit: string; expires_at: number; created_at: number }
export class WalletError extends Error { constructor(public code: "wallet_not_set" | "spend_refused" | "not_found", msg: string) { super(msg); } }

const periodSecs: Record<string, number> = { minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 };
export const getWallet = (env: Env, name: string) => env.DB.prepare("SELECT * FROM agent_wallets WHERE agent_name = ?").bind(name).first<WalletRow>();

/** Reads a JAW permission from the relay and checks it delegates native spend from `account` to this agent's key. */
export async function checkPermission(env: Env, agent: AgentRow, account: string, permissionId: string) {
  const p = await getPermissionFromRelay(permissionId as Hex, env.JAW_API_KEY);
  if (getAddress(p.spender) !== getAddress(agent.agent_key_address)) throw new WalletError("spend_refused", "permission spender is not this agent's key");
  if (getAddress(p.account) !== getAddress(account)) throw new WalletError("spend_refused", "permission belongs to a different account");
  if (Number(p.chainId) !== CHAIN) throw new WalletError("spend_refused", `permission is not on ${baseSepolia.name}`);
  const spend = p.spends.find((s) => s.token.toLowerCase() === NATIVE.toLowerCase());
  if (!spend) throw new WalletError("spend_refused", "permission has no native ETH allowance");
  return { account: getAddress(p.account), permission_id: p.permissionId as Hex, allowance_wei: BigInt(spend.allowance).toString(), unit: spend.unit, expires_at: p.end };
}

async function spentInPeriod(env: Env, w: WalletRow) {
  const since = now() - (periodSecs[w.unit] ?? 1e10);
  const r = await env.DB.prepare("SELECT amount_wei FROM payments WHERE agent_name = ? AND ts >= ? AND status IN ('sent','confirmed')").bind(w.agent_name, since).all<{ amount_wei: string }>();
  return r.results.reduce((s, x) => s + BigInt(x.amount_wei), 0n);
}

async function settlePending(env: Env, name: string) {
  const r = await env.DB.prepare("SELECT id, tx_hash FROM payments WHERE agent_name = ? AND status = 'sent' AND tx_hash IS NOT NULL ORDER BY id DESC LIMIT 3").bind(name).all<{ id: number; tx_hash: Hex }>();
  for (const p of r.results) {
    const rc = await payClient(env).getTransactionReceipt({ hash: p.tx_hash }).catch(() => null);
    if (rc) await env.DB.prepare("UPDATE payments SET status = ? WHERE id = ?").bind(rc.status === "success" ? "confirmed" : "failed", p.id).run();
  }
}

export async function walletStatus(env: Env, agent: AgentRow) {
  const w = await getWallet(env, agent.name);
  const pc = payClient(env);
  const gas = await pc.getBalance({ address: agent.agent_key_address }).catch(() => 0n);
  if (!w) return { configured: false, chain_id: CHAIN, chain: baseSepolia.name, agent_key: agent.agent_key_address, gas_balance_eth: formatEther(gas) };
  const [bal, spent, recent] = await Promise.all([
    pc.getBalance({ address: w.account }).catch(() => 0n), settlePending(env, agent.name).then(() => spentInPeriod(env, w)),
    env.DB.prepare("SELECT ts, connection_name, to_input, to_addr, amount_wei, memo, tx_hash, status FROM payments WHERE agent_name = ? ORDER BY id DESC LIMIT 20").bind(agent.name).all<any>(),
  ]);
  const allowance = BigInt(w.allowance_wei);
  return {
    configured: true, provider: "JAW", chain_id: CHAIN, chain: baseSepolia.name, explorer: EXPLORER, account: w.account, permission_id: w.permission_id, agent_key: agent.agent_key_address,
    allowance_eth: formatEther(allowance), period: w.unit, spent_this_period_eth: formatEther(spent), remaining_eth: formatEther(allowance > spent ? allowance - spent : 0n),
    account_balance_eth: formatEther(bal), gas_balance_eth: formatEther(gas), permission_expires_at: new Date(w.expires_at * 1000).toISOString(),
    payments: recent.results.map((p) => ({ ...p, amount_eth: formatEther(BigInt(p.amount_wei)), ts: new Date(p.ts * 1000).toISOString() })),
  };
}

/** Pays native ETH from the owner's JAW account through the agent's permission. The caller has already passed the ENS gate. */
export async function walletSend(env: Env, agent: AgentRow, conn: string | null, a: { to?: string; amount_eth?: string | number; memo?: string }) {
  const w = await getWallet(env, agent.name);
  if (!w) throw new WalletError("wallet_not_set", "no JAW wallet permission is connected for this agent");
  if (w.expires_at <= now()) throw new WalletError("spend_refused", "the JAW permission has expired");
  const input = String(a.to ?? "").trim();
  const to = isAddress(input) ? getAddress(input) : input.endsWith(".eth") ? await resolveAddr(client(env), input.toLowerCase(), env.UNIVERSAL_RESOLVER) : null;
  if (!to) throw new WalletError("not_found", `could not resolve ${input || "recipient"} to an address`);
  let value: bigint;
  try { value = parseEther(String(a.amount_eth ?? "")); } catch { throw new WalletError("spend_refused", "amount_eth must be a decimal ETH amount"); }
  if (value <= 0n) throw new WalletError("spend_refused", "amount must be positive");
  const allowance = BigInt(w.allowance_wei), spent = await spentInPeriod(env, w);
  if (spent + value > allowance) throw new WalletError("spend_refused", `over the ${formatEther(allowance)} ETH per ${w.unit} allowance (${formatEther(spent)} already spent)`);
  const memo = a.memo ? String(a.memo).slice(0, 140) : null;
  const ins = await env.DB.prepare("INSERT INTO payments (ts, agent_name, connection_name, to_input, to_addr, amount_wei, memo, status) VALUES (?,?,?,?,?,?,?, 'pending') RETURNING id").bind(now(), agent.name, conn, input, to, value.toString(), memo).first<{ id: number }>();
  const id = ins!.id;
  try {
    // The agent key is the permission's spender: it calls JAW's Permissions Manager directly, which checks the
    // permission and its spend limit on-chain and moves the ETH out of the owner's JAW account.
    const call = buildPermissionManagerCall(relayPermissionToPermission(await getPermissionFromRelay(w.permission_id, env.JAW_API_KEY)), [{ to, value }]);
    const signer = privateKeyToAccount((await decryptKey(env, agent.agent_key_enc)) as Hex);
    const tx = await createWalletClient({ account: signer, chain: baseSepolia, transport: http(env.WALLET_RPC_URL) }).sendTransaction({ to: call.to, data: call.data, value: 0n });
    await env.DB.prepare("UPDATE payments SET tx_hash = ?, status = 'sent' WHERE id = ?").bind(tx, id).run();
    const rc = await payClient(env).waitForTransactionReceipt({ hash: tx, pollingInterval: 3000, timeout: 24000 }).catch(() => null);
    const status = !rc ? "sent" : rc.status === "success" ? "confirmed" : "failed";
    await env.DB.prepare("UPDATE payments SET status = ? WHERE id = ?").bind(status, id).run();
    return { status, from: w.account, to, to_input: input, amount_eth: formatEther(value), via: "JAW Permissions Manager", permission_id: w.permission_id, tx_hash: tx, chain: baseSepolia.name, explorer: `${EXPLORER}/tx/${tx}` };
  } catch (e: any) {
    await env.DB.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(id).run();
    const msg = String(e?.shortMessage ?? e?.message ?? e).replace(/api-key=[^&\s"]+/g, "api-key=***").slice(0, 300);
    throw new WalletError("spend_refused", `JAW refused the payment: ${msg}`);
  }
}
