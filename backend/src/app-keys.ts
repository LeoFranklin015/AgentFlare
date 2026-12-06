import { ANY_TARGET, EMPTY_CALLDATA_FN_SEL, PERMISSIONS_MANAGER_ADDRESS } from "@jaw.id/core";
import { bytesToHex, encodeFunctionData, formatUnits, getAddress, hexToBytes, isAddress, parseEther, parseUnits, toFunctionSelector, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { SPEND_PERMISSIONS_MANAGER_ABI } from "../../node_modules/@jaw.id/core/dist/rpc/permissions.js";
import { type Env, now } from "./env";

/**
 * Per-app session keys. An app connected with `wallet:spend` gets its own key, which the owner's JAW account
 * authorizes on Sepolia with daily ETH and USDC caps, in the same batch as the ENS consent. The key is sealed with
 * a server secret and travels only inside that app's OAuth code and tokens: the database keeps the public
 * permission, never the key.
 */
export const APP_KEY_CHAIN = 11155111;
export const APP_KEY_DAYS = 30;
export const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
/** Circle's USDC on Sepolia. */
export const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
export const TOKENS = { ETH: { address: NATIVE, decimals: 18 }, USDC: { address: USDC, decimals: 6 } } as const;
export type TokenSymbol = keyof typeof TOKENS;
const TRANSFER = toFunctionSelector("transfer(address,uint256)");
const ZERO = "0x0000000000000000000000000000000000000000";
const DAY_PERIOD = 2;
const MAX_CAP = { ETH: parseEther("1"), USDC: parseUnits("1000", 6) };
const MAX_CUSTOM_CALLS = 8;
/** Gas the app's key gets: enough for about 25 payments at the current gas price, within fixed bounds. */
const KEY_GAS_PER_PAYMENT = 200_000n, KEY_GAS_PAYMENTS = 25n, MIN_KEY_GAS = parseEther("0.0001"), MAX_KEY_GAS = parseEther("0.005");

export interface CallPermission { target: Address; selector: Hex; checker: Address }
export interface AppPermission {
  account: Address; spender: Address; start: number; end: number; salt: bigint;
  calls: CallPermission[];
  spends: { token: Address; allowance: bigint; unit: "day"; multiplier: number }[];
}
export interface Call { to: Address; data: Hex; value?: Hex }
export interface AppPolicy { caps: Partial<Record<TokenSymbol, bigint>>; calls: CallPermission[] }

export const serializePermission = (p: AppPermission) => JSON.stringify(p, (_, v) => (typeof v === "bigint" ? v.toString() : v));
export function parsePermission(s: string): AppPermission {
  const p = JSON.parse(s);
  return { ...p, salt: BigInt(p.salt), spends: p.spends.map((x: any) => ({ ...x, allowance: BigInt(x.allowance) })) };
}
export const tokenOf = (address: string): TokenSymbol | null =>
  (Object.keys(TOKENS) as TokenSymbol[]).find((t) => TOKENS[t].address.toLowerCase() === address.toLowerCase()) ?? null;

/** The default calls for each capped token: plain ETH sends, and USDC `transfer`. */
export const defaultCall = (t: TokenSymbol): CallPermission =>
  t === "ETH" ? { target: ANY_TARGET as Address, selector: EMPTY_CALLDATA_FN_SEL as Hex, checker: ZERO } : { target: USDC, selector: TRANSFER, checker: ZERO };

/**
 * Reads the owner's choice from the consent page: daily caps (`eth`, `usdc`, decimal strings) and, optionally,
 * the exact calls the key may make (`calls`: `{ target, signature }`, or `{ token }` for a default call).
 * Without `calls`, each capped token gets its default call.
 */
export function parsePolicy(input: any): AppPolicy {
  const caps: AppPolicy["caps"] = {};
  for (const t of Object.keys(TOKENS) as TokenSymbol[]) {
    const raw = String(input?.[t.toLowerCase()] ?? "").trim();
    if (!raw || Number(raw) === 0) continue;
    let v: bigint;
    try { v = parseUnits(raw, TOKENS[t].decimals); } catch { throw new Error(`the ${t} cap must be a decimal amount`); }
    if (v <= 0n || v > MAX_CAP[t]) throw new Error(`the ${t} cap must be more than 0 and at most ${formatUnits(MAX_CAP[t], TOKENS[t].decimals)} ${t} a day`);
    caps[t] = v;
  }
  if (!Object.keys(caps).length) throw new Error("set a daily cap in ETH or USDC");
  if (input?.calls === undefined) return { caps, calls: (Object.keys(caps) as TokenSymbol[]).map(defaultCall) };
  if (!Array.isArray(input.calls) || !input.calls.length || input.calls.length > MAX_CUSTOM_CALLS) throw new Error(`allow between 1 and ${MAX_CUSTOM_CALLS} calls`);
  const calls = input.calls.map((c: any): CallPermission => {
    if (c?.token) {
      if (!(c.token in TOKENS)) throw new Error(`unknown token ${c.token}`);
      return defaultCall(c.token as TokenSymbol);
    }
    if (!isAddress(String(c?.target ?? ""))) throw new Error("each call needs a contract address");
    const sig = String(c?.signature ?? "").replace(/\s+/g, "");
    if (!/^[A-Za-z_$][\w$]*\([\w,\[\]()]*\)$/.test(sig)) throw new Error(`"${sig}" is not a function signature such as transfer(address,uint256)`);
    return { target: getAddress(c.target), selector: toFunctionSelector(sig), checker: ZERO };
  });
  return { caps, calls };
}

/** Gas to send the app's key with its grant. */
export const keyGas = (gasPrice: bigint) => {
  const g = gasPrice * KEY_GAS_PER_PAYMENT * KEY_GAS_PAYMENTS;
  return g < MIN_KEY_GAS ? MIN_KEY_GAS : g > MAX_KEY_GAS ? MAX_KEY_GAS : g;
};

/** The owner-account calls that authorize `spender` under `policy`, plus its gas top-up. */
export function appGrant(account: Address, spender: Address, policy: AppPolicy, gas: bigint) {
  const start = now();
  const permission: AppPermission = {
    account: getAddress(account), spender: getAddress(spender), start, end: start + APP_KEY_DAYS * 86400,
    salt: BigInt(bytesToHex(crypto.getRandomValues(new Uint8Array(32)))),
    calls: policy.calls,
    spends: (Object.entries(policy.caps) as [TokenSymbol, bigint][]).map(([t, allowance]) => ({ token: TOKENS[t].address, allowance, unit: "day", multiplier: 1 })),
  };
  const approve = encodeFunctionData({
    abi: SPEND_PERMISSIONS_MANAGER_ABI, functionName: "approve",
    args: [{ ...permission, spends: permission.spends.map((s) => ({ ...s, unit: DAY_PERIOD })) }],
  });
  const calls: Call[] = [{ to: PERMISSIONS_MANAGER_ADDRESS as Address, data: approve }];
  if (gas > 0n) calls.push({ to: permission.spender, data: "0x", value: toHex(gas) });
  return { permission, calls };
}

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const aesKey = (env: Env, usage: "encrypt" | "decrypt") => crypto.subtle.importKey("raw", fromB64u(env.AGENT_KEY_ENC_KEY), "AES-GCM", false, [usage]);
const aad = (connection: string) => new TextEncoder().encode(`agentflare-app-key:${connection}`);

/** A new session key for `connection`, sealed so it opens only with the server secret and for that connection. */
export async function newAppKey(env: Env, connection: string) {
  const pk = generatePrivateKey(), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(connection) }, await aesKey(env, "encrypt"), hexToBytes(pk)));
  const sealed = new Uint8Array(iv.length + ct.length); sealed.set(iv); sealed.set(ct, iv.length);
  return { address: privateKeyToAccount(pk).address, sealed: b64u(sealed) };
}

export async function openAppKey(env: Env, sealed: string, connection: string): Promise<Hex | null> {
  try {
    const all = fromB64u(sealed);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), additionalData: aad(connection) }, await aesKey(env, "decrypt"), all.slice(12));
    return bytesToHex(new Uint8Array(pt));
  } catch { return null; }
}

/** OAuth codes and tokens carry the sealed key after a dot; the stored hash covers the whole string. */
export const withSealedKey = (token: string, sealed?: string | null) => (sealed ? `${token}.${sealed}` : token);
export const sealedKeyOf = (token: string) => { const i = token.indexOf("."); return i > 0 ? token.slice(i + 1) : null; };
