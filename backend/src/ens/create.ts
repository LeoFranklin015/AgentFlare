import { type Address, type Hex, type PublicClient, encodeFunctionData, getAddress, keccak256, namehash, toHex, zeroAddress } from "viem";
import { accountSetters } from "./accounts";
import { ROLE_SET_TEXT, contract, dnsEncode, resolverAbi, textResource } from "./index";

// RegistryRolesLib / PermissionedResolverLib role bits
const R = { REGISTRAR: 1n << 0n, SET_PARENT: 1n << 8n, UNREGISTER: 1n << 12n, RENEW: 1n << 16n, SET_SUBREGISTRY: 1n << 20n, SET_RESOLVER: 1n << 24n, CAN_TRANSFER_ADMIN: (1n << 28n) << 128n, UPGRADE: 1n << 124n };
const withAdmin = (...r: bigint[]) => r.reduce((a, b) => a | b | (b << 128n), 0n);
/** The owner's only role on an agent name: delete it for good. No resolver, subregistry, renew or transfer rights. */
export const AGENT_NAME_ROLES = R.UNREGISTER;
/** The owner's roles on the agent's own app registry: connect, renew and disconnect app subnames. */
export const APP_OWNER_ROLES = withAdmin(R.REGISTRAR, R.RENEW, R.UNREGISTER);
const LINK_ROLES = withAdmin(R.SET_PARENT);
export const RESOLVER_ADMIN_ROLES = withAdmin(1n << 0n, 1n << 4n, 1n << 8n, 1n << 12n, 1n << 16n, 1n << 20n, 1n << 24n, 1n << 28n, 1n << 124n);
/** `initialize(grants, calls)` data for a PermissionedResolver owned by `owner` with `calls` applied during initialization. */
export const resolverInit = (owner: Address, calls: Hex[]) =>
  encodeFunctionData({ abi: contract("PermissionedResolverImpl").abi, functionName: "initialize", args: [[{ account: owner, roleBitmap: RESOLVER_ADMIN_ROLES }], calls] });
/** Owner transaction granting `agentKey` ROLE_SET_TEXT on the agent-status record only (the agent's liveness role). */
export const grantStatusRole = (name: string, agentKey: Address): Hex =>
  encodeFunctionData({ abi: resolverAbi, functionName: "grantSetterRoles", args: [encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsEncode(name), "agent-status", ""] }), agentKey] });
/** Owner transaction revoking the agent key's liveness role. */
export const revokeStatusRole = (agentKey: Address): Hex =>
  encodeFunctionData({ abi: resolverAbi, functionName: "revokeRoles", args: [textResource("agent-status"), ROLE_SET_TEXT, agentKey] });

export interface Tx { label: string; to: Address; data: Hex }

/**
 * Owner transactions creating the agent's own UserRegistry for app subnames: deploy it with the owner's app roles and
 * a temporary link role, point it at the agent name in `parentRegistry`, then drop the link role.
 */
export async function buildAppRegistryTxs(pc: PublicClient, p: { owner: Address; parentRegistry: Address; label: string; name: string }) {
  const factory = contract("VerifiableFactory"), userReg = contract("UserRegistryImpl");
  const init = encodeFunctionData({ abi: userReg.abi, functionName: "initialize", args: [[{ account: p.owner, roleBitmap: APP_OWNER_ROLES | LINK_ROLES }]] } as any);
  const deployArgs = [userReg.address, BigInt(keccak256(toHex(`apps:${p.name}:${Date.now()}:${Math.random()}`))), init];
  const { result } = await pc.simulateContract({ ...factory, functionName: "deployProxy", args: deployArgs, account: p.owner } as any);
  const registry = getAddress(result as Address);
  const txs: Tx[] = [
    { label: `Deploy ${p.name}'s app registry`, to: factory.address, data: encodeFunctionData({ abi: factory.abi, functionName: "deployProxy", args: deployArgs } as any) },
    { label: "Link the app registry to the agent name", to: registry, data: encodeFunctionData({ abi: userReg.abi, functionName: "setParent", args: [p.parentRegistry, p.label] } as any) },
    { label: "Drop the temporary link role", to: registry, data: encodeFunctionData({ abi: userReg.abi, functionName: "revokeRootRoles", args: [LINK_ROLES, p.owner] } as any) },
  ];
  return { registry, txs };
}
/** The owner's three creation transactions for <label>.<parent>; the resolver address is predicted by simulating the CREATE2 deploy from the owner. */
export async function buildCreateTxs(pc: PublicClient, p: { owner: Address; parent: string; label: string; agentKey: Address; mcpUrl: string; email: string; context: string; consent?: { expiresAt: bigint; signature: Hex } }) {
  const parentLabels = p.parent.split(".");
  if (parentLabels.length !== 2 || parentLabels[1] !== "eth") throw new Error("parent must be a second-level .eth name");
  const eth = contract("ETHRegistry"), factory = contract("VerifiableFactory"), impl = contract("PermissionedResolverImpl"), userReg = contract("UserRegistryImpl");
  const sub = getAddress((await pc.readContract({ ...eth, functionName: "getSubregistry", args: [parentLabels[0]] } as any)) as Address);
  if (sub === zeroAddress) throw new Error(`${p.parent} has no subregistry`);
  const expiry = (await pc.readContract({ ...eth, functionName: "findExpiry", args: [parentLabels[0]] } as any).catch(() => 0n)) as bigint;
  const name = `${p.label}.${p.parent}`, dns = dnsEncode(name);
  const set = (k: string, v: string) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dns, k, v] });
  const setters = [set("agent-status", "active"), set("agent-context", p.context), set("agent-endpoint[mcp]", p.mcpUrl), set("email", p.email), encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [dns, 60n, p.agentKey] }), ...(p.consent ? accountSetters(name, 11155111, p.agentKey, p.consent.expiresAt, p.consent.signature) : [])];
  const salt = BigInt(keccak256(toHex(`${name}:${Date.now()}:${Math.random()}`)));
  const deployArgs = [impl.address, salt, resolverInit(p.owner, setters)];
  const { result } = await pc.simulateContract({ ...factory, functionName: "deployProxy", args: deployArgs, account: p.owner } as any);
  const resolver = getAddress(result as Address);
  const exp = expiry > 0n ? expiry : BigInt(Math.floor(Date.now() / 1000) + 300 * 86400);
  const apps = await buildAppRegistryTxs(pc, { owner: p.owner, parentRegistry: sub, label: p.label, name });
  const txs: Tx[] = [
    { label: "Deploy the agent's resolver with its records", to: factory.address, data: encodeFunctionData({ abi: factory.abi, functionName: "deployProxy", args: deployArgs }) },
    ...apps.txs,
    { label: `Register ${name}`, to: sub, data: encodeFunctionData({ abi: userReg.abi, functionName: "register", args: [p.label, p.owner, apps.registry, resolver, AGENT_NAME_ROLES, exp] }) },
    { label: "Turn the agent on (grant agent-status role)", to: resolver, data: grantStatusRole(name, p.agentKey) },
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
    const apps = await buildAppRegistryTxs(pc, { owner: p.owner, parentRegistry: sub, label: p.label, name });
    txs.push(...apps.txs, { label: `Register ${name}`, to: sub, data: encodeFunctionData({ abi: userReg.abi, functionName: "register", args: [p.label, p.owner, apps.registry, p.resolver, AGENT_NAME_ROLES, exp] }) });
  }
  if (!p.live) txs.push({ label: "Turn the agent on (grant agent-status role)", to: p.resolver, data: grantStatusRole(name, p.agentKey) });
  return txs;
}
