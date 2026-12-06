import { ANY_TARGET, EMPTY_CALLDATA_FN_SEL, PERMISSIONS_MANAGER_ADDRESS } from "@jaw.id/core";
import { bytesToHex, encodeFunctionData, getAddress, hexToBytes, parseEther, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { SPEND_PERMISSIONS_MANAGER_ABI } from "../../node_modules/@jaw.id/core/dist/rpc/permissions.js";
import { type Env, now } from "./env";

/**
 * Per-app session keys. An app connected with `wallet:spend` gets its own key, which the owner's JAW account
 * authorizes on Sepolia with a daily native-ETH cap, in the same batch as the ENS consent. The key is sealed with
 * a server secret and travels only inside that app's OAuth code and tokens: the database keeps the public
 * permission, never the key.
 */
export const APP_KEY_CHAIN = 11155111;
export const APP_KEY_DAYS = 30;
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const ZERO = "0x0000000000000000000000000000000000000000";
const DAY_PERIOD = 2;
const MAX_ALLOWANCE = parseEther("1"), MAX_GAS = parseEther("0.05");

export interface AppPermission {
  account: Address; spender: Address; start: number; end: number; salt: bigint;
  calls: { target: Address; selector: Hex; checker: Address }[];
  spends: { token: Address; allowance: bigint; unit: "day"; multiplier: number }[];
}
export interface Call { to: Address; data: Hex; value?: Hex }

export const serializePermission = (p: AppPermission) => JSON.stringify(p, (_, v) => (typeof v === "bigint" ? v.toString() : v));
export function parsePermission(s: string): AppPermission {
  const p = JSON.parse(s);
  return { ...p, salt: BigInt(p.salt), spends: p.spends.map((x: any) => ({ ...x, allowance: BigInt(x.allowance) })) };
}

/** Reads the owner's chosen daily cap and gas top-up for the app's key. */
export function parseSpend(input: any): { allowance: bigint; gas: bigint } {
  let allowance: bigint, gas: bigint;
  try { allowance = parseEther(String(input?.allowance_eth ?? "")); gas = parseEther(String(input?.gas_eth ?? "0") || "0"); }
  catch { throw new Error("allowance_eth and gas_eth must be decimal ETH amounts"); }
  if (allowance <= 0n || allowance > MAX_ALLOWANCE) throw new Error("the daily cap must be more than 0 and at most 1 ETH");
  if (gas < 0n || gas > MAX_GAS) throw new Error("the gas top-up must be at most 0.05 ETH");
  return { allowance, gas };
}

/** The owner-account calls that authorize `spender` for up to `allowance` wei a day, plus its gas top-up. */
export function appGrant(account: Address, spender: Address, allowance: bigint, gas: bigint) {
  const start = now();
  const permission: AppPermission = {
    account: getAddress(account), spender: getAddress(spender), start, end: start + APP_KEY_DAYS * 86400,
    salt: BigInt(bytesToHex(crypto.getRandomValues(new Uint8Array(32)))),
    calls: [{ target: ANY_TARGET as Address, selector: EMPTY_CALLDATA_FN_SEL as Hex, checker: ZERO }],
    spends: [{ token: NATIVE, allowance, unit: "day", multiplier: 1 }],
  };
  const approve = encodeFunctionData({
    abi: SPEND_PERMISSIONS_MANAGER_ABI, functionName: "approve",
    args: [{ ...permission, spends: permission.spends.map((s) => ({ ...s, unit: DAY_PERIOD })) }],
  } as any);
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
