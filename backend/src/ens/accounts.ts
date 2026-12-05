// ENSIP-28 (Draft): owned accounts listed as ENSIP-24 data records, each with an EIP-712 consent proof.
import { type Address, type Hex, type PublicClient, decodeAbiParameters, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, getAddress, namehash, recoverTypedDataAddress } from "viem";
import { dnsEncode, profileAbi, resolverAbi, universalResolver } from "./index";

export const CONSENT_TYPES = { Consent: [{ name: "node", type: "bytes32" }, { name: "accountChainId", type: "uint256" }, { name: "account", type: "address" }, { name: "expiresAt", type: "uint256" }] } as const;
export const consentDomain = (recordsChainId: number) => ({ name: "ENS Name Owned Accounts", version: "1", chainId: recordsChainId }) as const;
export const consentTypedData = (name: string, recordsChainId: number, accountChainId: number, account: Address, expiresAt: bigint) => ({
  domain: consentDomain(recordsChainId), types: CONSENT_TYPES, primaryType: "Consent" as const,
  message: { node: namehash(name), accountChainId: BigInt(accountChainId), account, expiresAt },
});
export const proofKey = (chainId: number, account: Address) => `accounts[${chainId}][${account.toLowerCase()}]`;

/** setData calls listing one account on one chain with its proof (for initialize setters or a multicall). */
export function accountSetters(name: string, chainId: number, account: Address, expiresAt: bigint, signature: Hex): Hex[] {
  const dns = dnsEncode(name), set = (k: string, v: Hex) => encodeFunctionData({ abi: resolverAbi, functionName: "setData", args: [dns, k, v] });
  return [
    set("accounts-chains", encodeAbiParameters([{ type: "uint256" }], [BigInt(chainId)])),
    set(`accounts[${chainId}]`, encodeAbiParameters([{ type: "address" }], [account])),
    set(proofKey(chainId, account), encodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], [expiresAt, signature])),
  ];
}

async function readData(pc: PublicClient, name: string, keys: string[], urOverride?: string): Promise<(Hex | null)[]> {
  const ur = universalResolver(urOverride);
  const r = await pc.multicall({ allowFailure: true, contracts: keys.map((k) => ({ ...ur, functionName: "resolve", args: [dnsEncode(name), encodeFunctionData({ abi: profileAbi, functionName: "data", args: [namehash(name), k] })] })) as any[] });
  return r.map((x) => { if (x.status !== "success") return null; const v = decodeFunctionResult({ abi: profileAbi, functionName: "data", data: (x.result as any)[0] }) as Hex; return v && v !== "0x" ? v : null; });
}
const words = (v: Hex) => Array.from({ length: (v.length - 2) / 64 }, (_, i) => `0x${v.slice(2 + i * 64, 2 + (i + 1) * 64)}` as Hex);

export interface OwnedAccount { chainId: number; account: Address; expiresAt: number | null; verified: boolean; reason?: string }
/** ENSIP-28 verification: ERC-1271 for contracts on the records chain, otherwise ecrecover; rejects missing, expired or > 2 years out. */
export async function verifyAccounts(pc: PublicClient, name: string, recordsChainId: number, urOverride?: string, nowS = Math.floor(Date.now() / 1000)): Promise<OwnedAccount[]> {
  const [chainsV] = await readData(pc, name, ["accounts-chains"], urOverride);
  if (!chainsV) return [];
  const chains = words(chainsV).map((w) => Number(BigInt(w))).slice(0, 8);
  const lists = await readData(pc, name, chains.map((c) => `accounts[${c}]`), urOverride);
  const pairs = chains.flatMap((c, i) => (lists[i] ? words(lists[i]!).slice(0, 16).map((w) => ({ chainId: c, account: getAddress(`0x${w.slice(-40)}`) })) : []));
  const proofs = await readData(pc, name, pairs.map((p) => proofKey(p.chainId, p.account)), urOverride);
  return Promise.all(pairs.map(async (p, i): Promise<OwnedAccount> => {
    const v = proofs[i];
    if (!v) return { ...p, expiresAt: null, verified: false, reason: "no proof record" };
    let expiresAt: bigint, signature: Hex;
    try { [expiresAt, signature] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], v) as [bigint, Hex]; } catch { return { ...p, expiresAt: null, verified: false, reason: "malformed proof" }; }
    const exp = Number(expiresAt), base = { ...p, expiresAt: exp };
    if (!exp || signature === "0x") return { ...base, verified: false, reason: "empty proof" };
    if (nowS >= exp) return { ...base, verified: false, reason: "expired" };
    if (exp - nowS > 2 * 365 * 86400) return { ...base, verified: false, reason: "expires more than 2 years out" };
    const td = consentTypedData(name, recordsChainId, p.chainId, p.account, expiresAt);
    try {
      if (p.chainId === recordsChainId) {
        const ok = await pc.verifyTypedData({ address: p.account, signature, ...td } as any);
        return ok ? { ...base, verified: true } : { ...base, verified: false, reason: "bad signature" };
      }
      const signer = await recoverTypedDataAddress({ signature, ...td } as any);
      return signer === p.account ? { ...base, verified: true } : { ...base, verified: false, reason: "bad signature (ecrecover only off-chain)" };
    } catch { return { ...base, verified: false, reason: "bad signature" }; }
  }));
}
