"use client";
import { Account, ANY_TARGET, EMPTY_CALLDATA_FN_SEL, JAW, type JawTheme, type WalletGrantPermissionsResponse } from "@jaw.id/core";
import { createPublicClient, encodeFunctionData, http, parseAbi } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createBundlerClient, createPaymasterClient } from "viem/account-abstraction";
import { sepolia } from "viem/chains";
import { api, session } from "./api";
import { toWei } from "./format";
import type { Hex, Tx } from "./types";

export const SEPOLIA = "0xaa36a7";
export const BASE_SEPOLIA = "0x14a34";
export const BASE_SEPOLIA_RPC = "https://sepolia.base.org";
export const BASESCAN = "https://sepolia.basescan.org";
export const ETHERSCAN = "https://sepolia.etherscan.io";
const SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const ZERO = "0x0000000000000000000000000000000000000000";

const PERMISSIONS_ABI = parseAbi([
  "struct CallPermission { address target; bytes4 selector; address checker; }",
  "struct SpendLimit { address token; uint160 allowance; uint8 unit; uint16 multiplier; }",
  "struct Permission { address account; address spender; uint48 start; uint48 end; uint256 salt; CallPermission[] calls; SpendLimit[] spends; }",
  "struct Call { address target; uint256 value; bytes data; }",
  "function executeBatch(Permission permission, Call[] calls)",
  "function isApproved(Permission permission) view returns (bool)",
]);

interface Provider { request(args: { method: string; params?: unknown }): Promise<unknown> }
interface Scope { version: string; chainId: number; manager: Hex; calls: { target: Hex; selector: Hex; checker?: Hex }[] }
interface StoredPermission { account: Hex; spender: Hex; start: number | string; end: number | string; salt: string; calls: Scope["calls"] }
interface StoredSession { pk: Hex; version: string; permission: StoredPermission }

let apiKey = "";
let keysUrl: string | undefined;
let sdk: { provider: Provider; disconnect(): Promise<void> } | null = null;
const sepoliaClient = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC) });

export const configureJaw = (key: string, keys?: string) => { apiKey = key; keysUrl = keys || undefined; };

const JAW_KEYS_MARK = "agentflare.jawKeys";
const clearJawStorage = () => { for (const k of Object.keys(localStorage)) if (k.startsWith("jaw:") || k.startsWith("jawsdk")) localStorage.removeItem(k); };

/** The keys popup in Agentflare's palette (globals.css), with the brand orange as its primary colour. */
const KEYS_THEME: JawTheme = {
  mode: "light",
  borderRadius: "md",
  colors: {
    background: "#f2f2f2", foreground: "#313131", card: "#ffffff", cardForeground: "#313131", popover: "#ffffff", popoverForeground: "#313131",
    primary: "#f6821f", primaryForeground: "#ffffff", secondary: "#f7f7f7", secondaryForeground: "#313131", muted: "#f7f7f7", mutedForeground: "#595959",
    accent: "#fff4ea", accentForeground: "#c2570c", destructive: "#b20f03", destructiveForeground: "#ffffff", success: "#2d7d0b", successForeground: "#ffffff",
    border: "#d9d9d9", input: "#b6b6b6", ring: "#fbad41", halo: "#f6821f", identiconTile: "#fff4ea",
  },
};

/** The JAW passkey wallet (keys app popup), created once per page. */
export function jaw(): Provider {
  if (!sdk) {
    // JAW caches the connected account per origin, not per keys app; drop it when the keys app changes.
    if ((localStorage.getItem(JAW_KEYS_MARK) ?? "") !== (keysUrl ?? "")) clearJawStorage();
    localStorage.setItem(JAW_KEYS_MARK, keysUrl ?? "");
    const j = JAW.create({ apiKey, appName: "Agentflare", appLogoUrl: `${location.origin}/icon.png`, defaultChainId: 84532, theme: KEYS_THEME, preference: { showTestnets: true, ...(keysUrl && { keysUrl }) } });
    sdk = { provider: j.provider as unknown as Provider, disconnect: () => j.disconnect() };
  }
  return sdk.provider;
}

export async function connect(chainId?: string): Promise<Hex> {
  const p = jaw();
  const [account] = (await p.request({ method: "eth_requestAccounts" })) as Hex[];
  if (chainId) await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] }).catch(() => {});
  return account;
}

/** Signs in with the JAW account: SIWE message from the backend, signed in the JAW popup. */
export async function signIn() {
  const address = await connect();
  const { nonce, message } = await api<{ nonce: string; message: string }>("/api/session/nonce", { body: { address } });
  const hex = `0x${[...new TextEncoder().encode(message)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const signature = await jaw().request({ method: "personal_sign", params: [hex, address] });
  const s = await api<{ token: string; address: string }>("/api/session/verify", { body: { nonce, signature } });
  session.save(s.token, s.address, keysUrl ?? "");
  return s.address;
}

/** Ends the console session and removes every JAW account and session key this browser holds. */
export async function signOut() {
  const token = session.token();
  if (token) fetch("/api/session/logout", { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
  try { await sdk?.disconnect(); } catch { /* already disconnected */ }
  sdk = null;
  clearJawStorage();
  for (const k of Object.keys(localStorage)) if (k.startsWith("agentflare.jawsess.")) localStorage.removeItem(k);
  session.clear();
}

const permissionStruct = (p: StoredPermission) => ({
  account: p.account, spender: p.spender, start: Number(p.start), end: Number(p.end), salt: BigInt(p.salt),
  calls: p.calls.map((c) => ({ target: c.target, selector: c.selector, checker: c.checker ?? ZERO })), spends: [],
});

/**
 * The browser's session key for owner actions on Sepolia. The owner's JAW account grants it a permission scoped
 * to Agentflare's ENS calls once (`confirm` shows the explanation first); owner actions then need no popup.
 */
async function sessionKey(owner: string, confirm: () => Promise<void>, notify: (m: string) => void) {
  const scope = await api<Scope>("/api/jaw/scope");
  const key = `agentflare.jawsess.${owner.toLowerCase()}`, now = Math.floor(Date.now() / 1000);
  let s: StoredSession | null = null;
  try { s = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { s = null; }
  if (s && (s.version !== scope.version || Number(s.permission.end) < now + 600 || s.permission.account.toLowerCase() !== owner.toLowerCase())) s = null;
  if (s && !(await sepoliaClient.readContract({ address: scope.manager, abi: PERMISSIONS_ABI, functionName: "isApproved", args: [permissionStruct(s.permission)] }).catch(() => false))) s = null;
  const pk = s?.pk ?? generatePrivateKey();
  const smartAccount = (await Account.fromLocalAccount({ chainId: scope.chainId, apiKey }, privateKeyToAccount(pk))).getSmartAccount();
  if (!s) {
    const funded = api<{ hash?: Hex }>("/api/jaw/topup", { body: {} }).then((f) => f.hash && sepoliaClient.waitForTransactionReceipt({ hash: f.hash }));
    funded.catch(() => {});
    await confirm();
    notify("Approve with your passkey…");
    await funded.catch(() => {});
    const account = await connect(SEPOLIA);
    if (account.toLowerCase() !== owner.toLowerCase()) throw new Error(`Your passkey wallet is on ${account}, but you signed in as ${owner}`);
    let res: WalletGrantPermissionsResponse | null = null;
    for (let n = 1; !res; n++) {
      try {
        res = (await jaw().request({ method: "wallet_grantPermissions", params: [{ expiry: now + 30 * 86400, chainId: SEPOLIA, spender: smartAccount.address, permissions: { calls: scope.calls }, note: "Agentflare: create and manage your agents from this browser for 30 days", capabilities: { gasLimits: heavyGasLimits(SESSION_GRANT_CALL_GAS) } }] })) as WalletGrantPermissionsResponse;
      } catch (e) {
        const err = e as { code?: number; message?: string };
        if (n >= 3 || err.code === 4001 || /reject|denied|cancel/i.test(err.message ?? "")) throw e;
        notify(`The wallet network did not confirm the approval. Please approve once more (${n + 1} of 3).`);
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    s = { pk, version: scope.version, permission: { account: res.account ?? account, spender: res.spender ?? smartAccount.address, start: res.start, end: res.end, salt: res.salt, calls: scope.calls } };
    localStorage.setItem(key, JSON.stringify(s));
  }
  return { scope, smartAccount, session: s };
}

/** Runs owner transactions on Sepolia as the owner's JAW account, through the session key and Agentflare's sponsored bundler. */
export async function sendViaSession(owner: string, txs: Tx[], confirm: () => Promise<void>, notify: (m: string) => void): Promise<Hex> {
  const { scope, smartAccount, session: s } = await sessionKey(owner, confirm, notify);
  const data = encodeFunctionData({ abi: PERMISSIONS_ABI, functionName: "executeBatch", args: [permissionStruct(s.permission), txs.map((t) => ({ target: t.to, value: 0n, data: t.data }))] });
  const transport = http("/api/bundler", { fetchOptions: { headers: { authorization: `Bearer ${session.token()}` } } });
  const bundler = createBundlerClient({
    client: sepoliaClient, transport, paymaster: createPaymasterClient({ transport }),
    userOperation: {
      estimateFeesPerGas: async () => {
        const gasPrice = bundler.request as unknown as (a: { method: "pimlico_getUserOperationGasPrice"; params: [] }) => Promise<{ fast: { maxFeePerGas: Hex; maxPriorityFeePerGas: Hex } }>;
        const r = await gasPrice({ method: "pimlico_getUserOperationGasPrice", params: [] });
        return { maxFeePerGas: BigInt(r.fast.maxFeePerGas), maxPriorityFeePerGas: BigInt(r.fast.maxPriorityFeePerGas) };
      },
    },
  });
  notify("Sending from your passkey account…");
  const hash = await bundler.sendUserOperation({ account: smartAccount, calls: [{ to: scope.manager, data }] });
  const r = await bundler.waitForUserOperationReceipt({ hash, timeout: 180_000 });
  if (!r.success) throw new Error(`Transaction reverted: ${r.receipt.transactionHash}`);
  return r.receipt.transactionHash;
}

/** Call gas for owner batches sent with the passkey: agent creation deploys two proxies and sets up roles in one batch. */
const PASSKEY_BATCH_CALL_GAS = 6_000_000n;

/** Sends owner transactions on Sepolia as one batch from the owner's JAW account, approved with the passkey. Agentflare tops up its gas first. */
export async function sendWithPasskey(owner: string, txs: Tx[], notify: (m: string) => void): Promise<Hex> {
  notify("Preparing gas…");
  const funded = await api<{ hash?: Hex }>("/api/jaw/topup", { body: {} }).catch(() => null);
  if (funded?.hash) await sepoliaClient.waitForTransactionReceipt({ hash: funded.hash });
  const account = await connect(SEPOLIA);
  if (account.toLowerCase() !== owner.toLowerCase()) throw new Error(`Your passkey wallet is on ${account}, but you signed in as ${owner}`);
  notify(txs.length > 1 ? `Approve ${txs.length} calls as one transaction with your passkey…` : "Approve with your passkey…");
  return sendCallsAndWait(SEPOLIA, account, txs.map((t) => ({ to: t.to, data: t.data })), PASSKEY_BATCH_CALL_GAS, () => notify("Confirming on Sepolia…"));
}

export async function baseSepoliaBalance(address: string) {
  const r = await fetch(BASE_SEPOLIA_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] }) });
  return BigInt((await r.json()).result ?? "0x0");
}

/** Grants the agent key a daily native-ETH allowance from the owner's JAW account on Base Sepolia. */
export async function grantAllowance(agentKey: Hex, agentName: string, amountEth: string, expiry: number) {
  const account = await connect(BASE_SEPOLIA);
  const res = (await jaw().request({
    method: "wallet_grantPermissions",
    params: [{ expiry, chainId: BASE_SEPOLIA, spender: agentKey, permissions: { calls: [{ target: ANY_TARGET, selector: EMPTY_CALLDATA_FN_SEL }], spends: [{ token: NATIVE, allowance: toWei(amountEth).toString(), unit: "day" }] }, note: `Agentflare: ${agentName} may spend up to ${amountEth} ETH a day` }],
  })) as WalletGrantPermissionsResponse;
  return { account: res.account ?? account, permissionId: res.permissionId };
}

/** Sends Base Sepolia ETH from the owner's JAW account to the agent key, for its gas. */
export async function sendGas(from: Hex, agentKey: Hex, amountEth: string) {
  await connect(BASE_SEPOLIA);
  await jaw().request({ method: "wallet_sendCalls", params: [{ version: "2.0.0", chainId: BASE_SEPOLIA, from, calls: [{ to: agentKey, value: `0x${toWei(amountEth).toString(16)}` }] }] });
}

export async function revokeAllowance(account: Hex, permissionId: Hex) {
  await connect(BASE_SEPOLIA);
  await jaw().request({ method: "wallet_revokePermissions", params: [{ id: permissionId, address: account }] });
}

/** Call gas for the session grant: JAW's bundler underestimates it for a scope of this size. */
const SESSION_GRANT_CALL_GAS = 1_500_000n;

/** Optional userOp gas limits for heavy Sepolia calls. JAW versions that do not read them ignore them (`optional: true`). */
const heavyGasLimits = (callGas: bigint) => ({ optional: true, callGasLimit: `0x${callGas.toString(16)}`, verificationGasLimit: "0x493e0" });

/** Sends calls from the JAW account and waits for the transaction hash. */
export async function sendCallsAndWait(chainId: string, from: Hex, calls: { to: Hex; data?: Hex; value?: Hex }[], callGas?: bigint, onSent?: () => void): Promise<Hex> {
  const capabilities = callGas ? { gasLimits: heavyGasLimits(callGas) } : undefined;
  const sent = (await jaw().request({ method: "wallet_sendCalls", params: [{ version: "2.0.0", chainId, from, calls, capabilities }] })) as string | { id: string };
  const id = typeof sent === "string" ? sent : sent.id;
  onSent?.();
  for (let i = 0; i < 90; i++) {
    const s = (await jaw().request({ method: "wallet_getCallsStatus", params: [id] })) as { status: number | string; receipts?: { transactionHash: Hex; status: string }[] };
    const r = s.receipts?.[0];
    if (r) { if (r.status !== "0x1" && r.status !== "success") throw new Error(`Transaction reverted: ${r.transactionHash}`); return r.transactionHash; }
    if (s.status === 400 || s.status === 500 || s.status === "failure") throw new Error("The wallet could not send the transaction");
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("Timed out waiting for the transaction");
}
