import {
  type Abi, type Address, type Hex, type PublicClient, concat, createPublicClient, encodeAbiParameters,
  encodeFunctionData, getAddress, http, keccak256, namehash, stringToBytes, toHex, zeroAddress,
} from "viem";
import { sepolia } from "viem/chains";
import deployments from "./gen/deployments.sepolia.json";

type Name = keyof typeof deployments.contracts;
export const contract = (n: Name) => ({ address: getAddress(deployments.contracts[n].address), abi: deployments.contracts[n].abi as Abi });
export const resolverAbi = contract("PermissionedResolverImpl").abi;
export const ROLE_SET_TEXT = 1n << 4n;

export const dnsEncode = (name: string): Hex =>
  concat([...name.split(".").filter(Boolean).flatMap((l) => { const b = stringToBytes(l); return [toHex(b.length, { size: 1 }), toHex(b)]; }), "0x00"]);
// PermissionedResolverLib.resource(namehash(name), keccak256(key))
export const textResource = (name: string, key: string) =>
  BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [namehash(name), keccak256(stringToBytes(key))])));

export const makeClient = (rpc: string): PublicClient =>
  createPublicClient({ chain: sepolia, transport: http(rpc) }) as PublicClient;
export const universalResolver = (override?: string) => ({ address: getAddress(override || contract("UniversalResolverV2").address), abi: contract("UniversalResolverV2").abi });

export interface GateReads { block: bigint; resolverOnChain: Address | null; agentKeyLive: boolean; scopes: string | null }

export const SCOPES_KEY = "agentflare-scopes", APP_KEY = "agentflare-app", LEGACY_SCOPES_KEY = "limen-scopes";
/** One multicall: the agent's resolver per UniversalResolverV2, the agent-status role, and (optionally) a connection's scopes (current key, then the legacy key). */
export async function readGate(pc: PublicClient, p: { urOverride?: string; agentName: string; resolver: Address; agentKey: Address; connectionName?: string; block: bigint }): Promise<GateReads> {
  const ur = universalResolver(p.urOverride);
  const contracts: any[] = [
    { ...ur, functionName: "findResolver", args: [dnsEncode(p.agentName)] },
    { address: p.resolver, abi: resolverAbi, functionName: "hasRoles", args: [textResource(p.agentName, "agent-status"), ROLE_SET_TEXT, p.agentKey] },
  ];
  if (p.connectionName) for (const k of [SCOPES_KEY, LEGACY_SCOPES_KEY]) contracts.push({ address: p.resolver, abi: resolverAbi, functionName: "text", args: [namehash(p.connectionName), k] });
  const r = await pc.multicall({ contracts, allowFailure: true, blockNumber: p.block });
  const found = r[0].status === "success" ? getAddress((r[0].result as any)[0]) : null;
  return {
    block: p.block,
    resolverOnChain: found && found !== zeroAddress ? found : null,
    agentKeyLive: r[1].status === "success" && r[1].result === true,
    scopes: p.connectionName ? ([r[2], r[3]].map((x) => (x.status === "success" ? (x.result as string) : "")).find(Boolean) ?? (r[2].status === "success" ? "" : null)) : null,
  };
}

/** Text records for any name via UniversalResolverV2.resolve (works for any resolver type). */
export async function resolveTexts(pc: PublicClient, name: string, keys: string[], urOverride?: string): Promise<Record<string, string | null>> {
  const ur = universalResolver(urOverride);
  const r = await pc.multicall({
    allowFailure: true,
    contracts: keys.map((k) => ({ ...ur, functionName: "resolve", args: [dnsEncode(name), encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(name), k] })] })) as any[],
  });
  const { decodeFunctionResult } = await import("viem");
  return Object.fromEntries(keys.map((k, i) => {
    if (r[i].status !== "success") return [k, null];
    const v = decodeFunctionResult({ abi: resolverAbi, functionName: "text", data: (r[i].result as any)[0] }) as string;
    return [k, v || null];
  }));
}

/** The ETH address record of any ENS name, via UniversalResolverV2. */
export async function resolveAddr(pc: PublicClient, name: string, urOverride?: string): Promise<Address | null> {
  const ur = universalResolver(urOverride);
  try {
    const r = (await pc.readContract({ ...ur, functionName: "resolve", args: [dnsEncode(name), encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [namehash(name)] })] } as any)) as any;
    const { decodeFunctionResult } = await import("viem");
    const a = decodeFunctionResult({ abi: resolverAbi, functionName: "addr", data: r[0] }) as Address;
    return a && a !== zeroAddress ? getAddress(a) : null;
  } catch { return null; }
}

export async function findOwner(pc: PublicClient, name: string, urOverride?: string): Promise<Address | null> {
  const ur = universalResolver(urOverride);
  try { const o = (await pc.readContract({ ...ur, functionName: "findOwner", args: [dnsEncode(name)] } as any)) as Address; return o === zeroAddress ? null : getAddress(o); } catch { return null; }
}

export const encodeConnectionRecords = (connectionName: string, scopes: string, app: string): Hex =>
  encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [[
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [namehash(connectionName), SCOPES_KEY, scopes] }),
    encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [namehash(connectionName), APP_KEY, app] }),
  ]] });
