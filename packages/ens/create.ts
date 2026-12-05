import { type Address, type Hex, type PublicClient, encodeFunctionData, getAddress, keccak256, namehash, toHex, zeroAddress } from "viem";
import { accountSetters } from "./accounts";
import { contract, dnsEncode, resolverAbi } from "./index";

// RegistryRolesLib / PermissionedResolverLib role bits
const R = { REGISTRAR: 1n << 0n, SET_PARENT: 1n << 8n, UNREGISTER: 1n << 12n, RENEW: 1n << 16n, SET_SUBREGISTRY: 1n << 20n, SET_RESOLVER: 1n << 24n, CAN_TRANSFER_ADMIN: (1n << 28n) << 128n, UPGRADE: 1n << 124n };
const withAdmin = (...r: bigint[]) => r.reduce((a, b) => a | b | (b << 128n), 0n);
export const SUBNAME_ROLES = withAdmin(R.SET_SUBREGISTRY, R.SET_RESOLVER) | R.CAN_TRANSFER_ADMIN;
export const RESOLVER_ADMIN_ROLES = withAdmin(1n << 0n, 1n << 4n, 1n << 8n, 1n << 12n, 1n << 16n, 1n << 20n, 1n << 24n, 1n << 28n, 1n << 32n, 1n << 36n, 1n << 124n);

export interface Tx { label: string; to: Address; data: Hex }
/** The owner's three creation transactions for <label>.<parent>; the resolver address is predicted by simulating the CREATE2 deploy from the owner. */
export async function buildCreateTxs(pc: PublicClient, p: { owner: Address; parent: string; label: string; agentKey: Address; mcpUrl: string; email: string; context: string; consent?: { expiresAt: bigint; signature: Hex } }) {
  const parentLabels = p.parent.split(".");
  if (parentLabels.length !== 2 || parentLabels[1] !== "eth") throw new Error("parent must be a second-level .eth name");
  const eth = contract("ETHRegistry"), factory = contract("VerifiableFactory"), impl = contract("PermissionedResolverImpl"), userReg = contract("UserRegistryImpl");
  const sub = getAddress((await pc.readContract({ ...eth, functionName: "getSubregistry", args: [parentLabels[0]] } as any)) as Address);
  if (sub === zeroAddress) throw new Error(`${p.parent} has no subregistry`);
  const expiry = (await pc.readContract({ ...eth, functionName: "findExpiry", args: [parentLabels[0]] } as any).catch(() => 0n)) as bigint;
  const name = `${p.label}.${p.parent}`, node = namehash(name);
  const set = (k: string, v: string) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [node, k, v] });
  const setters = [set("agent-status", "active"), set("agent-context", p.context), set("agent-endpoint[mcp]", p.mcpUrl), set("email", p.email), encodeFunctionData({ abi: resolverAbi, functionName: "setAddr", args: [node, p.agentKey] }), ...(p.consent ? accountSetters(name, 11155111, p.agentKey, p.consent.expiresAt, p.consent.signature) : [])];
  const salt = BigInt(keccak256(toHex(`${name}:${Date.now()}:${Math.random()}`)));
  const deployArgs = [impl.address, salt, encodeFunctionData({ abi: impl.abi, functionName: "initialize", args: [p.owner, RESOLVER_ADMIN_ROLES, setters] })];
  const { result } = await pc.simulateContract({ ...factory, functionName: "deployProxy", args: deployArgs, account: p.owner } as any);
  const resolver = getAddress(result as Address);
  const exp = expiry > 0n ? expiry : BigInt(Math.floor(Date.now() / 1000) + 300 * 86400);
  const txs: Tx[] = [
    { label: "Deploy the agent's resolver with its records", to: factory.address, data: encodeFunctionData({ abi: factory.abi, functionName: "deployProxy", args: deployArgs }) },
    { label: `Register ${name}`, to: sub, data: encodeFunctionData({ abi: userReg.abi, functionName: "register", args: [p.label, p.owner, zeroAddress, resolver, SUBNAME_ROLES, exp] }) },
    { label: "Turn the agent on (grant agent-status role)", to: resolver, data: encodeFunctionData({ abi: resolverAbi, functionName: "authorizeTextRoles", args: [dnsEncode(name), "agent-status", p.agentKey, true] }) },
  ];
  return { name, resolver, txs };
}

/** Remaining transactions for a half-created agent (resolver deployed and/or name registered). */
export async function buildResumeTxs(pc: PublicClient, p: { owner: Address; parent: string; label: string; agentKey: Address; resolver: Address; registered: boolean; live: boolean }) {
  const name = `${p.label}.${p.parent}`, txs: Tx[] = [];
  if (!p.registered) {
    const eth = contract("ETHRegistry"), userReg = contract("UserRegistryImpl"), parentLabel = p.parent.split(".")[0];
    const sub = getAddress((await pc.readContract({ ...eth, functionName: "getSubregistry", args: [parentLabel] } as any)) as Address);
    const expiry = (await pc.readContract({ ...eth, functionName: "findExpiry", args: [parentLabel] } as any).catch(() => 0n)) as bigint;
    const exp = expiry > 0n ? expiry : BigInt(Math.floor(Date.now() / 1000) + 300 * 86400);
    txs.push({ label: `Register ${name}`, to: sub, data: encodeFunctionData({ abi: userReg.abi, functionName: "register", args: [p.label, p.owner, zeroAddress, p.resolver, SUBNAME_ROLES, exp] }) });
  }
  if (!p.live) txs.push({ label: "Turn the agent on (grant agent-status role)", to: p.resolver, data: encodeFunctionData({ abi: resolverAbi, functionName: "authorizeTextRoles", args: [dnsEncode(name), "agent-status", p.agentKey, true] }) });
  return txs;
}
