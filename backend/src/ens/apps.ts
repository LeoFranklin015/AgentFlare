import { type Address, type Hex, type PublicClient, encodeFunctionData, getAddress, labelhash, zeroAddress } from "viem";
import { contract } from "./index";

const registryAbi = () => contract("UserRegistryImpl").abi;
const read = (pc: PublicClient, address: Address, functionName: string, args: unknown[]) =>
  pc.readContract({ address, abi: registryAbi(), functionName, args } as any) as Promise<any>;

/** Registry holding `name` itself, walked down from the .eth registry; null when a level has none. */
async function registryHolding(pc: PublicClient, name: string): Promise<Address | null> {
  const labels = name.split(".");
  let registry = contract("ETHRegistry").address as Address;
  for (let i = labels.length - 2; i > 0; i--) {
    registry = getAddress(await read(pc, registry, "getSubregistry", [labels[i]]));
    if (registry === zeroAddress) return null;
  }
  return registry;
}

/** The agent's own app registry (its ENSv2 subregistry), or null for agents created without one. */
export async function appRegistryOf(pc: PublicClient, agentName: string): Promise<Address | null> {
  const parent = await registryHolding(pc, agentName);
  if (!parent) return null;
  const apps = getAddress(await read(pc, parent, "getSubregistry", [agentName.split(".")[0]]));
  return apps === zeroAddress ? null : apps;
}

/**
 * Owner call registering the app login `connection` (e.g. chatgpt.<agent>) as a real subname in the agent's app
 * registry: owned by the agent owner, no roles on it, the agent's resolver, expiring with the agent's lease.
 * Null when the agent has no app registry or the subname is already registered.
 */
export async function appRegisterCall(pc: PublicClient, p: { connection: string; agentName: string; owner: Address; resolver: Address }): Promise<{ to: Address; data: Hex } | null> {
  const apps = await appRegistryOf(pc, p.agentName);
  if (!apps) return null;
  const label = p.connection.split(".")[0];
  if (getAddress(await read(pc, apps, "findOwner", [label])) !== zeroAddress) return null;
  const parent = (await registryHolding(pc, p.agentName))!;
  const expiry = BigInt(await read(pc, parent, "getExpiry", [BigInt(labelhash(p.agentName.split(".")[0]))]));
  return { to: apps, data: encodeFunctionData({ abi: registryAbi(), functionName: "register", args: [label, p.owner, zeroAddress, p.resolver, 0n, expiry] } as any) };
}
