import { getPermissionFromRelay } from "@jaw.id/core";
import { createPublicClient, createWalletClient, formatEther, getAddress, http, isAddress, parseEther, type Address, type Chain, type Hex } from "viem";
import { baseSepolia, sepolia } from "viem/chains";
import { relayPermissionToPermission } from "../../node_modules/@jaw.id/core/dist/rpc/permissions.js";
import { buildPermissionManagerCall } from "../../node_modules/@jaw.id/core/dist/account/smartAccount.js";
import { privateKeyToAccount } from "viem/accounts";
import { APP_KEY_CHAIN, openAppKey, parsePermission, type AppPermission } from "./app-keys";
import { resolveAddr } from "./ens/index";
import { type AgentRow, type Env, decryptKey, now } from "./env";
import { client } from "./gate";

// Workers reject RequestInit.cache values other than no-store/no-cache; the JAW SDK's HTTP client sets "default".
const stripCache = <T extends RequestInit | undefined>(init: T): T => { if (init && "cache" in init) { const { cache, ...rest } = init as RequestInit; return rest as T; } return init; };
const BaseRequest = globalThis.Request, baseFetch = globalThis.fetch;
globalThis.Request = class extends BaseRequest { constructor(input: RequestInfo | URL, init?: RequestInit) { super(input, stripCache(init)); } } as typeof Request;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => baseFetch(input, stripCache(init))) as typeof fetch;

/**
 * The agent-wide allowance pays on Base Sepolia. An app connected with its own session key pays on Sepolia, where
 * its permission was granted in the same batch as the ENS consent.
 */
export const CHAIN = baseSepolia.id;
export const EXPLORER = "https://sepolia.basescan.org";
const APP_EXPLORER = "https://sepolia.etherscan.io";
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

async function spentSince(env: Env, where: "agent_name" | "connection_name", key: string, chainId: number, since: number) {
  const legacy = chainId === CHAIN ? " OR chain_id IS NULL" : "";
  const r = await env.DB.prepare(`SELECT amount_wei FROM payments WHERE ${where} = ? AND (chain_id = ?${legacy}) AND ts >= ? AND status IN ('sent','confirmed')`).bind(key, chainId, since).all<{ amount_wei: string }>();
  return r.results.reduce((s, x) => s + BigInt(x.amount_wei), 0n);
}
const spentInPeriod = (env: Env, w: WalletRow) => spentSince(env, "agent_name", w.agent_name, CHAIN, now() - (periodSecs[w.unit] ?? 1e10));
const appSpentToday = (env: Env, conn: string) => spentSince(env, "connection_name", conn, APP_KEY_CHAIN, now() - periodSecs.day);

async function settlePending(env: Env, name: string) {
  const r = await env.DB.prepare("SELECT id, tx_hash, chain_id FROM payments WHERE agent_name = ? AND status = 'sent' AND tx_hash IS NOT NULL ORDER BY id DESC LIMIT 3").bind(name).all<{ id: number; tx_hash: Hex; chain_id: number | null }>();
  for (const p of r.results) {
    const rc = await (p.chain_id === APP_KEY_CHAIN ? client(env) : payClient(env)).getTransactionReceipt({ hash: p.tx_hash }).catch(() => null);
    if (rc) await env.DB.prepare("UPDATE payments SET status = ? WHERE id = ?").bind(rc.status === "success" ? "confirmed" : "failed", p.id).run();
  }
}

const recentPayments = async (env: Env, where: "agent_name" | "connection_name", key: string) => {
  const r = await env.DB.prepare(`SELECT ts, connection_name, to_input, to_addr, amount_wei, memo, tx_hash, status, chain_id FROM payments WHERE ${where} = ? ORDER BY id DESC LIMIT 20`).bind(key).all<any>();
  return r.results.map(({ chain_id, ...p }) => ({ ...p, chain: chain_id === APP_KEY_CHAIN ? sepolia.name : baseSepolia.name, amount_eth: formatEther(BigInt(p.amount_wei)), ts: new Date(p.ts * 1000).toISOString() }));
};

/** The app's own session-key permission, if it was connected with a spend limit. */
export async function getAppPermission(env: Env, conn: string): Promise<AppPermission | null> {
  const r = await env.DB.prepare("SELECT permission FROM connections WHERE connection_name = ? AND permission IS NOT NULL").bind(conn).first<{ permission: string }>();
  return r ? parsePermission(r.permission) : null;
}

/** Cap, spend today and balances of an app's session key, for the dashboard and `wallet_status`. */
export async function appSpend(env: Env, conn: string, p: AppPermission) {
  const allowance = p.spends[0]?.allowance ?? 0n;
  const [spent, gas] = await Promise.all([appSpentToday(env, conn), client(env).getBalance({ address: p.spender }).catch(() => 0n)]);
  return {
    chain: sepolia.name, account: p.account, session_key: p.spender, allowance_eth: formatEther(allowance), period: "day",
    spent_today_eth: formatEther(spent), remaining_eth: formatEther(allowance > spent ? allowance - spent : 0n), gas_balance_eth: formatEther(gas), expires_at: p.end,
  };
}

export async function walletStatus(env: Env, agent: AgentRow, conn?: string) {
  const app = conn ? await getAppPermission(env, conn) : null;
  if (app) {
    await settlePending(env, agent.name);
    const [spend, bal, payments] = await Promise.all([appSpend(env, conn!, app), client(env).getBalance({ address: app.account }).catch(() => 0n), recentPayments(env, "connection_name", conn!)]);
    return { configured: true, provider: "JAW", kind: "app_session_key", chain_id: APP_KEY_CHAIN, explorer: APP_EXPLORER, ...spend, account_balance_eth: formatEther(bal), permission_expires_at: new Date(app.end * 1000).toISOString(), payments };
  }
  const w = await getWallet(env, agent.name);
  const pc = payClient(env);
  const gas = await pc.getBalance({ address: agent.agent_key_address }).catch(() => 0n);
  if (!w) return { configured: false, chain_id: CHAIN, chain: baseSepolia.name, agent_key: agent.agent_key_address, gas_balance_eth: formatEther(gas) };
  const [bal, spent, payments] = await Promise.all([
    pc.getBalance({ address: w.account }).catch(() => 0n), settlePending(env, agent.name).then(() => spentInPeriod(env, w)), recentPayments(env, "agent_name", agent.name),
  ]);
  const allowance = BigInt(w.allowance_wei);
  return {
    configured: true, provider: "JAW", kind: "agent_allowance", chain_id: CHAIN, chain: baseSepolia.name, explorer: EXPLORER, account: w.account, permission_id: w.permission_id, agent_key: agent.agent_key_address,
    allowance_eth: formatEther(allowance), period: w.unit, spent_this_period_eth: formatEther(spent), remaining_eth: formatEther(allowance > spent ? allowance - spent : 0n),
    account_balance_eth: formatEther(bal), gas_balance_eth: formatEther(gas), permission_expires_at: new Date(w.expires_at * 1000).toISOString(), payments,
  };
}

interface Rail { chain: Chain; rpc: string; explorer: string; permission: Parameters<typeof buildPermissionManagerCall>[0]; signer: Hex; permission_id?: Hex; via: string }

async function parsePayment(env: Env, a: { to?: string; amount_eth?: string | number; memo?: string }) {
  const input = String(a.to ?? "").trim();
  const to = isAddress(input) ? getAddress(input) : input.endsWith(".eth") ? await resolveAddr(client(env), input.toLowerCase(), env.UNIVERSAL_RESOLVER) : null;
  if (!to) throw new WalletError("not_found", `could not resolve ${input || "recipient"} to an address`);
  let value: bigint;
  try { value = parseEther(String(a.amount_eth ?? "")); } catch { throw new WalletError("spend_refused", "amount_eth must be a decimal ETH amount"); }
  if (value <= 0n) throw new WalletError("spend_refused", "amount must be positive");
  return { input, to: to as Address, value, memo: a.memo ? String(a.memo).slice(0, 140) : null };
}

/** The spender key calls JAW's Permissions Manager, which checks the permission and its cap on-chain and moves the ETH out of the owner's account. */
async function pay(env: Env, agent: AgentRow, conn: string | null, rail: Rail, p: Awaited<ReturnType<typeof parsePayment>>) {
  const ins = await env.DB.prepare("INSERT INTO payments (ts, agent_name, connection_name, to_input, to_addr, amount_wei, memo, status, chain_id) VALUES (?,?,?,?,?,?,?, 'pending', ?) RETURNING id").bind(now(), agent.name, conn, p.input, p.to, p.value.toString(), p.memo, rail.chain.id).first<{ id: number }>();
  const id = ins!.id;
  try {
    const call = buildPermissionManagerCall(rail.permission, [{ to: p.to, value: p.value }]);
    const tx = await createWalletClient({ account: privateKeyToAccount(rail.signer), chain: rail.chain, transport: http(rail.rpc) }).sendTransaction({ to: call.to, data: call.data, value: 0n });
    await env.DB.prepare("UPDATE payments SET tx_hash = ?, status = 'sent' WHERE id = ?").bind(tx, id).run();
    const rc = await createPublicClient({ chain: rail.chain, transport: http(rail.rpc) }).waitForTransactionReceipt({ hash: tx, pollingInterval: 3000, timeout: 24000 }).catch(() => null);
    const status = !rc ? "sent" : rc.status === "success" ? "confirmed" : "failed";
    await env.DB.prepare("UPDATE payments SET status = ? WHERE id = ?").bind(status, id).run();
    return { status, from: rail.permission.account, to: p.to, to_input: p.input, amount_eth: formatEther(p.value), via: rail.via, permission_id: rail.permission_id, tx_hash: tx, chain: rail.chain.name, explorer: `${rail.explorer}/tx/${tx}` };
  } catch (e: any) {
    await env.DB.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(id).run();
    const msg = String(e?.shortMessage ?? e?.message ?? e).replace(/api-key=[^&\s"]+/g, "api-key=***").slice(0, 300);
    throw new WalletError("spend_refused", `JAW refused the payment: ${msg}`);
  }
}

/**
 * Pays native ETH from the owner's JAW account. An app with its own session key pays through that key, which only
 * the app's token carries; otherwise the agent-wide allowance pays. The caller has already passed the ENS gate.
 */
export async function walletSend(env: Env, agent: AgentRow, conn: string | null, a: { to?: string; amount_eth?: string | number; memo?: string }, sealedKey?: string | null) {
  const app = conn ? await getAppPermission(env, conn) : null;
  if (app) {
    if (!sealedKey) throw new WalletError("wallet_not_set", "this token carries no session key; reconnect the app to use its spend limit");
    const pk = await openAppKey(env, sealedKey, conn!);
    if (!pk || privateKeyToAccount(pk).address !== getAddress(app.spender)) throw new WalletError("spend_refused", "this token's session key is no longer the app's spender; reconnect the app");
    if (app.end <= now()) throw new WalletError("spend_refused", "the app's spend permission has expired; reconnect the app");
    const p = await parsePayment(env, a), allowance = app.spends[0]?.allowance ?? 0n, spent = await appSpentToday(env, conn!);
    if (spent + p.value > allowance) throw new WalletError("spend_refused", `over this app's ${formatEther(allowance)} ETH per day limit (${formatEther(spent)} already spent)`);
    return pay(env, agent, conn, { chain: sepolia, rpc: env.SEPOLIA_RPC_URL, explorer: APP_EXPLORER, permission: app, signer: pk, via: "JAW Permissions Manager (app session key)" }, p);
  }
  const w = await getWallet(env, agent.name);
  if (!w) throw new WalletError("wallet_not_set", "no JAW wallet permission is connected for this agent");
  if (w.expires_at <= now()) throw new WalletError("spend_refused", "the JAW permission has expired");
  const p = await parsePayment(env, a), allowance = BigInt(w.allowance_wei), spent = await spentInPeriod(env, w);
  if (spent + p.value > allowance) throw new WalletError("spend_refused", `over the ${formatEther(allowance)} ETH per ${w.unit} allowance (${formatEther(spent)} already spent)`);
  const permission = relayPermissionToPermission(await getPermissionFromRelay(w.permission_id, env.JAW_API_KEY));
  const signer = (await decryptKey(env, agent.agent_key_enc)) as Hex;
  return pay(env, agent, conn, { chain: baseSepolia, rpc: env.WALLET_RPC_URL, explorer: EXPLORER, permission, signer, permission_id: w.permission_id, via: "JAW Permissions Manager" }, p);
}
