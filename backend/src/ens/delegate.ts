import { type Address, encodeFunctionData, getAddress, keccak256, labelhash, type PublicClient, toHex } from "viem";
import type { Tx } from "./create";
import { contract } from "./index";

// Root roles an imported name's owner delegates on its subregistry so another account can run agents under it.
export const OPERATOR_ROLES = { registrar: 1n << 0n, renew: 1n << 16n };
export const OPERATOR_BITMAP = OPERATOR_ROLES.registrar | OPERATOR_ROLES.renew;
const withAdmin = (...r: bigint[]) => r.reduce((a, b) => a | b | (b << 128n), 0n);
// RegistryRolesLib: registrar, register-reserved, set-parent, unregister, renew, set-subregistry, set-resolver, set-uri, upgrade; plus can-transfer-admin.
const REGISTRY_OWNER_ROLES = withAdmin(1n << 0n, 1n << 4n, 1n << 8n, 1n << 12n, 1n << 16n, 1n << 20n, 1n << 24n, 1n << 36n, 1n << 124n) | ((1n << 28n) << 128n);
const ROLE_SET_SUBREGISTRY = 1n << 20n;
export const userRegistry = (address: string) => ({ address: address as `0x${string}`, abi: contract("UserRegistryImpl").abi });

export async function subregistryOf(pc: PublicClient, name: string): Promise<string | null> {
  if (name.split(".").length !== 2) return null;
  const sub = String(await pc.readContract({ ...contract("ETHRegistry"), functionName: "getSubregistry", args: [name.split(".")[0]] } as any).catch(() => "0x0000000000000000000000000000000000000000"));
  return /^0x0{40}$/i.test(sub) ? null : sub;
}

export const hasRootRoles = (pc: PublicClient, sub: string, roles: bigint, who: string) =>
  pc.readContract({ ...userRegistry(sub), functionName: "hasRootRoles", args: [roles, who] } as any).then(Boolean).catch(() => false);

/** Whether `who` can give an operator roles under `name`: as admin on its subregistry, or by setting a new subregistry. */
export async function canDelegate(pc: PublicClient, name: string, sub: string | null, who: string) {
  if (sub) return hasRootRoles(pc, sub, OPERATOR_BITMAP << 128n, who);
  return pc.readContract({ ...contract("ETHRegistry"), functionName: "hasRoles", args: [BigInt(labelhash(name.split(".")[0])), ROLE_SET_SUBREGISTRY, who] } as any).then(Boolean).catch(() => false);
}

/**
 * The owner's transactions that let `operator` create and renew subnames of `name`. With a subregistry, one role
 * grant on it. Without one, a new UserRegistry is deployed with the owner as admin and the operator's roles, given
 * its canonical parent, and set as the name's subregistry.
 */
export async function buildDelegateTxs(pc: PublicClient, p: { name: string; sub: string | null; owner: Address; operator: Address; revoke?: boolean }): Promise<Tx[]> {
  const userImpl = contract("UserRegistryImpl");
  if (p.sub) {
    const fn = p.revoke ? "revokeRootRoles" : "grantRootRoles";
    return [{ label: `${p.revoke ? "Revoke" : "Grant"} roles on ${p.name}`, to: getAddress(p.sub), data: encodeFunctionData({ abi: userImpl.abi, functionName: fn, args: [OPERATOR_BITMAP, p.operator] } as any) }];
  }
  const eth = contract("ETHRegistry"), factory = contract("VerifiableFactory"), label = p.name.split(".")[0];
  const init = encodeFunctionData({ abi: userImpl.abi, functionName: "initialize", args: [[{ account: p.owner, roleBitmap: REGISTRY_OWNER_ROLES }, { account: p.operator, roleBitmap: OPERATOR_BITMAP }]] } as any);
  const deployArgs = [userImpl.address, BigInt(keccak256(toHex(`${p.name}:${p.owner}:${Date.now()}`))), init];
  const { result } = await pc.simulateContract({ ...factory, functionName: "deployProxy", args: deployArgs, account: p.owner } as any);
  const registry = getAddress(result as Address);
  return [
    { label: `Deploy a subname registry for ${p.name}`, to: factory.address, data: encodeFunctionData({ abi: factory.abi, functionName: "deployProxy", args: deployArgs } as any) },
    { label: "Link the registry to its parent name", to: registry, data: encodeFunctionData({ abi: userImpl.abi, functionName: "setParent", args: [eth.address, label] } as any) },
    { label: `Point ${p.name} at the registry`, to: eth.address, data: encodeFunctionData({ abi: eth.abi, functionName: "setSubregistry", args: [BigInt(labelhash(label)), registry] } as any) },
  ];
}
