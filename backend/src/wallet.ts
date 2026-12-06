import { getPermissionFromRelay } from "@jaw.id/core";
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatEther, formatUnits, getAddress, http, isAddress, isHex, parseEther, parseUnits, type Address, type Chain, type Hex } from "viem";
import { baseSepolia, sepolia } from "viem/chains";
import { relayPermissionToPermission } from "../../node_modules/@jaw.id/core/dist/rpc/permissions.js";
import { buildPermissionManagerCall } from "../../node_modules/@jaw.id/core/dist/account/smartAccount.js";
import { privateKeyToAccount } from "viem/accounts";
import { APP_KEY_CHAIN, openAppKey, parsePermission, tokenOf, TOKENS, type AppPermission, type TokenSymbol } from "./app-keys";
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

async function spentSince(env: Env, where: "agent_name" | "connection_name", key: string, chainId: number, token: TokenSymbol, since: number) {
  const legacy = chainId === CHAIN ? " OR chain_id IS NULL" : "";
  const r = await env.DB.prepare(`SELECT amount_wei FROM payments WHERE ${where} = ? AND (chain_id = ?${legacy}) AND COALESCE(token, 'ETH') = ? AND ts >= ? AND status IN ('sent','confirmed')`).bind(key, chainId, token, since).all<{ amount_wei: string }>();
  return r.results.reduce((s, x) => s + BigInt(x.amount_wei), 0n);
}
const spentInPeriod = (env: Env, w: WalletRow) => spentSince(env, "agent_name", w.agent_name, CHAIN, "ETH", now() - (periodSecs[w.unit] ?? 1e10));
/** Spend under the app's current permission only: a reconnected app starts its new caps from zero, as on-chain. */
const appSpentToday = (env: Env, conn: string, app: AppPermission, token: TokenSymbol) =>
  spentSince(env, "connection_name", conn, APP_KEY_CHAIN, token, Math.max(now() - periodSecs.day, app.start));

async function settlePending(env: Env, name: string) {
  const r = await env.DB.prepare("SELECT id, tx_hash, chain_id FROM payments WHERE agent_name = ? AND status = 'sent' AND tx_hash IS NOT NULL ORDER BY id DESC LIMIT 3").bind(name).all<{ id: number; tx_hash: Hex; chain_id: number | null }>();
  for (const p of r.results) {
    const rc = await (p.chain_id === APP_KEY_CHAIN ? client(env) : payClient(env)).getTransactionReceipt({ hash: p.tx_hash }).catch(() => null);
    if (rc) await env.DB.prepare("UPDATE payments SET status = ? WHERE id = ?").bind(rc.status === "success" ? "confirmed" : "failed", p.id).run();
  }
}

const recentPayments = async (env: Env, where: "agent_name" | "connection_name", key: string) => {
  const r = await env.DB.prepare(`SELECT ts, connection_name, to_input, to_addr, amount_wei, memo, tx_hash, status, chain_id, token FROM payments WHERE ${where} = ? ORDER BY id DESC LIMIT 20`).bind(key).all<any>();
  return r.results.map(({ chain_id, token, ...p }) => {
    const t: TokenSymbol = token ?? "ETH", amount = formatUnits(BigInt(p.amount_wei), TOKENS[t].decimals);
    return { ...p, chain: chain_id === APP_KEY_CHAIN ? sepolia.name : baseSepolia.name, token: t, amount, amount_eth: t === "ETH" ? amount : undefined, ts: new Date(p.ts * 1000).toISOString() };
  });
};

/** The app's own session-key permission, if it was connected with a spend limit. */
export async function getAppPermission(env: Env, conn: string): Promise<AppPermission | null> {
  const r = await env.DB.prepare("SELECT permission FROM connections WHERE connection_name = ? AND permission IS NOT NULL").bind(conn).first<{ permission: string }>();
  return r ? parsePermission(r.permission) : null;
}

/** Caps, spend today and the key's gas of an app's session key, for the dashboard and `wallet_status`. */
export async function appSpend(env: Env, conn: string, p: AppPermission) {
  const [spends, gas] = await Promise.all([
    Promise.all(p.spends.map(async (s) => {
      const t = tokenOf(s.token) ?? "ETH", d = TOKENS[t].decimals, spent = await appSpentToday(env, conn, p, t);
      return { token: t, allowance: formatUnits(s.allowance, d), spent_today: formatUnits(spent, d), remaining: formatUnits(s.allowance > spent ? s.allowance - spent : 0n, d) };
    })),
    client(env).getBalance({ address: p.spender }).catch(() => 0n),
  ]);
  return { chain: sepolia.name, account: p.account, session_key: p.spender, period: "day", spends, calls: p.calls.length, gas_balance_eth: formatEther(gas), expires_at: p.end };
}

export async function walletStatus(env: Env, agent: AgentRow, conn?: string) {
  const app = conn ? await getAppPermission(env, conn) : null;
  if (app) {
    await settlePending(env, agent.name);
    const [spend, bal, payments] = await Promise.all([appSpend(env, conn!, app), client(env).getBalance({ address: app.account }).catch(() => 0n), recentPayments(env, "connection_name", conn!)]);
    return { configured: true, provider: "passkey smart account", kind: "app_session_key", chain_id: APP_KEY_CHAIN, explorer: APP_EXPLORER, ...spend, account_balance_eth: formatEther(bal), permission_expires_at: new Date(app.end * 1000).toISOString(), payments };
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
    configured: true, provider: "passkey smart account", kind: "agent_allowance", chain_id: CHAIN, chain: baseSepolia.name, explorer: EXPLORER, account: w.account, permission_id: w.permission_id, agent_key: agent.agent_key_address,
    allowance_eth: formatEther(allowance), period: w.unit, spent_this_period_eth: formatEther(spent), remaining_eth: formatEther(allowance > spent ? allowance - spent : 0n),
    account_balance_eth: formatEther(bal), gas_balance_eth: formatEther(gas), permission_expires_at: new Date(w.expires_at * 1000).toISOString(), payments,
  };
}

interface Rail { chain: Chain; rpc: string; explorer: string; permission: Parameters<typeof buildPermissionManagerCall>[0]; signer: Hex; permission_id?: Hex; via: string }
interface Payment { input: string; to: Address; token: TokenSymbol; amount: bigint; memo: string | null; calls: { to: Address; value?: bigint; data?: Hex }[]; quote?: { amount_usd: number; eth_usd: number } }

const resolveRecipient = async (env: Env, input: string) => {
  const to = isAddress(input) ? getAddress(input) : input.endsWith(".eth") ? await resolveAddr(client(env), input.toLowerCase(), env.UNIVERSAL_RESOLVER) : null;
  if (!to) throw new WalletError("not_found", `could not resolve ${input || "recipient"} to an address`);
  return to as Address;
};

const parseAmount = (raw: unknown, token: TokenSymbol) => {
  let v: bigint;
  try { v = parseUnits(String(raw ?? ""), TOKENS[token].decimals); } catch { throw new WalletError("spend_refused", "amount must be a decimal amount"); }
  if (v <= 0n) throw new WalletError("spend_refused", "amount must be positive");
  return v;
};

/** ETH for a dollar amount at Coinbase's spot price, rounded up to the gwei. */
async function ethForUsd(usd: number) {
  const r: any = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", { headers: { accept: "application/json", "user-agent": "agentflare-edge" } }).then((x) => x.json()).catch(() => null);
  const price = Number(r?.data?.amount);
  if (!(price > 0)) throw new WalletError("spend_refused", "could not read the ETH price; pass amount in ETH instead");
  return { eth: (Math.ceil((usd / price) * 1e9) / 1e9).toFixed(9), price };
}

type PayArgs = { to?: string; amount?: string | number; amount_eth?: string | number; amount_usd?: string | number; token?: string; memo?: string };

/** A payment of ETH or USDC: a plain value transfer, or the token's `transfer`. A dollar amount is converted at the current price. */
async function parsePayment(env: Env, a: PayArgs): Promise<Payment> {
  const token = String(a.token ?? "ETH").toUpperCase() as TokenSymbol;
  if (!(token in TOKENS)) throw new WalletError("spend_refused", `token must be ${Object.keys(TOKENS).join(" or ")}`);
  let raw = a.amount ?? a.amount_eth, quote: Payment["quote"];
  if (raw == null && a.amount_usd != null) {
    const usd = Number(a.amount_usd);
    if (!(usd > 0)) throw new WalletError("spend_refused", "amount_usd must be a positive number");
    if (token === "USDC") raw = usd.toFixed(6);
    else { const q = await ethForUsd(usd); raw = q.eth; quote = { amount_usd: usd, eth_usd: q.price }; }
  }
  const input = String(a.to ?? "").trim(), to = await resolveRecipient(env, input), amount = parseAmount(raw, token);
  const calls = token === "ETH" ? [{ to, value: amount }] : [{ to: TOKENS[token].address as Address, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }) }];
  return { input, to, token, amount, memo: a.memo ? String(a.memo).slice(0, 140) : null, calls, quote };
}

/** The spender key calls JAW's Permissions Manager, which checks the permission and its caps on-chain and runs the calls from the owner's account. */
async function pay(env: Env, agent: AgentRow, conn: string | null, rail: Rail, p: Payment) {
  const ins = await env.DB.prepare("INSERT INTO payments (ts, agent_name, connection_name, to_input, to_addr, amount_wei, memo, status, chain_id, token) VALUES (?,?,?,?,?,?,?, 'pending', ?, ?) RETURNING id").bind(now(), agent.name, conn, p.input, p.to, p.amount.toString(), p.memo, rail.chain.id, p.token).first<{ id: number }>();
  const id = ins!.id;
  try {
    const call = buildPermissionManagerCall(rail.permission, p.calls);
    const tx = await createWalletClient({ account: privateKeyToAccount(rail.signer), chain: rail.chain, transport: http(rail.rpc) }).sendTransaction({ to: call.to, data: call.data, value: 0n });
    await env.DB.prepare("UPDATE payments SET tx_hash = ?, status = 'sent' WHERE id = ?").bind(tx, id).run();
    const rc = await createPublicClient({ chain: rail.chain, transport: http(rail.rpc) }).waitForTransactionReceipt({ hash: tx, pollingInterval: 3000, timeout: 24000 }).catch(() => null);
    const status = !rc ? "sent" : rc.status === "success" ? "confirmed" : "failed";
    await env.DB.prepare("UPDATE payments SET status = ? WHERE id = ?").bind(status, id).run();
    const amount = formatUnits(p.amount, TOKENS[p.token].decimals);
    return { status, from: rail.permission.account, to: p.to, to_input: p.input, token: p.token, amount, ...(p.token === "ETH" && { amount_eth: amount }), ...(p.quote && { quote: p.quote }), via: rail.via, permission_id: rail.permission_id, tx_hash: tx, chain: rail.chain.name, explorer: `${rail.explorer}/tx/${tx}` };
  } catch (e: any) {
    await env.DB.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").bind(id).run();
    const msg = String(e?.shortMessage ?? e?.message ?? e).replace(/api-key=[^&\s"]+/g, "api-key=***").slice(0, 300);
    throw new WalletError("spend_refused", `The wallet refused the payment: ${msg}`);
  }
}

/** The app's permission and its key, opened from the token. */
async function appRail(env: Env, conn: string, app: AppPermission, sealedKey?: string | null): Promise<Rail> {
  if (!sealedKey) throw new WalletError("wallet_not_set", "this token carries no session key; reconnect the app to use its spend limit");
  const pk = await openAppKey(env, sealedKey, conn);
  if (!pk || privateKeyToAccount(pk).address !== getAddress(app.spender)) throw new WalletError("spend_refused", "this token's session key is no longer the app's spender; reconnect the app");
  if (app.end <= now()) throw new WalletError("spend_refused", "the app's spend permission has expired; reconnect the app");
  return { chain: sepolia, rpc: env.SEPOLIA_RPC_URL, explorer: APP_EXPLORER, permission: app, signer: pk, via: "Permissions Manager (app session key)" };
}

async function checkAppCap(env: Env, conn: string, app: AppPermission, token: TokenSymbol, amount: bigint) {
  const cap = app.spends.find((s) => tokenOf(s.token) === token)?.allowance;
  if (!cap) throw new WalletError("spend_refused", `this app has no ${token} allowance`);
  const spent = await appSpentToday(env, conn, app, token), d = TOKENS[token].decimals;
  if (spent + amount > cap) throw new WalletError("spend_refused", `over this app's ${formatUnits(cap, d)} ${token} per day limit (${formatUnits(spent, d)} already spent)`);
}

/**
 * Pays ETH or USDC from the owner's JAW account. An app with its own session key pays through that key, which only
 * the app's token carries; otherwise the agent-wide allowance pays ETH. The caller has already passed the ENS gate.
 */
export async function walletSend(env: Env, agent: AgentRow, conn: string | null, a: PayArgs, sealedKey?: string | null) {
  const app = conn ? await getAppPermission(env, conn) : null;
  if (app) {
    const rail = await appRail(env, conn!, app, sealedKey), p = await parsePayment(env, a);
    await checkAppCap(env, conn!, app, p.token, p.amount);
    return pay(env, agent, conn, rail, p);
  }
  const w = await getWallet(env, agent.name);
  if (!w) throw new WalletError("wallet_not_set", "no wallet permission is connected for this agent");
  if (w.expires_at <= now()) throw new WalletError("spend_refused", "the wallet permission has expired");
  const p = await parsePayment(env, a);
  if (p.token !== "ETH") throw new WalletError("spend_refused", "the agent-wide allowance pays ETH only; reconnect the app with a USDC cap");
  const allowance = BigInt(w.allowance_wei), spent = await spentInPeriod(env, w);
  if (spent + p.amount > allowance) throw new WalletError("spend_refused", `over the ${formatEther(allowance)} ETH per ${w.unit} allowance (${formatEther(spent)} already spent)`);
  const permission = relayPermissionToPermission(await getPermissionFromRelay(w.permission_id, env.JAW_API_KEY));
  const signer = (await decryptKey(env, agent.agent_key_enc)) as Hex;
  return pay(env, agent, conn, { chain: baseSepolia, rpc: env.WALLET_RPC_URL, explorer: EXPLORER, permission, signer, permission_id: w.permission_id, via: "Permissions Manager" }, p);
}

/** Runs a contract call the owner allowed this app's key under "Customize allowed calls". The Permissions Manager enforces the call list and the caps. */
export async function walletCall(env: Env, agent: AgentRow, conn: string, a: { to?: string; data?: string; value_eth?: string | number; memo?: string }, sealedKey?: string | null) {
  const app = await getAppPermission(env, conn);
  if (!app) throw new WalletError("wallet_not_set", "contract calls need the app's own session key; reconnect the app with a spend limit");
  const rail = await appRail(env, conn, app, sealedKey);
  const to = getAddress(await resolveRecipient(env, String(a.to ?? "").trim()));
  const data = String(a.data ?? "");
  if (!isHex(data) || data.length < 10) throw new WalletError("spend_refused", "data must be 0x-prefixed calldata with a function selector");
  const value = a.value_eth === undefined || a.value_eth === "" ? 0n : parseAmount(a.value_eth, "ETH");
  if (value > 0n) await checkAppCap(env, conn, app, "ETH", value);
  return pay(env, agent, conn, rail, { input: to, to, token: "ETH", amount: value, memo: a.memo ? String(a.memo).slice(0, 140) : null, calls: [{ to, value, data: data as Hex }] });
}
