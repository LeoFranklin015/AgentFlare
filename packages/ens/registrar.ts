import { type Abi, type Address, type Hex, type PublicClient, encodeFunctionData, getAddress, parseAbiItem } from "viem";
import cfg from "./gen/agentflare.sepolia.json";
import type { Tx } from "./create";

type Reg = { address: Address; abi: Abi; maxLease: number; maxAgentsPerOwner: number; deployBlock: number; sponsor?: Address };
/** The AgentflareRegistrar deployed for `parent`, if any (from the deploy script's output; nothing hard-coded). */
export function registrarFor(parent: string): Reg | null {
  const r = (cfg.registrars as Record<string, any>)[parent];
  return r ? { address: getAddress(r.address), abi: cfg.abi as Abi, maxLease: r.maxLease, maxAgentsPerOwner: r.maxAgentsPerOwner, deployBlock: r.deployBlock, sponsor: r.sponsor && !/^0x0{40}$/i.test(r.sponsor) ? getAddress(r.sponsor) : undefined } : null;
}
/** The registrar managing `label`.`parent`: the current one, or an earlier one that created it. */
export async function registrarOf(pc: PublicClient, parent: string, label: string): Promise<Reg | null> {
  const cur = registrarFor(parent);
  if (!cur) return null;
  const legacy = (((cfg as any).legacy ?? {})[parent] ?? []) as any[];
  for (const r of [cur, ...legacy.map((l) => ({ ...cur, address: getAddress(l.address), maxLease: l.maxLease, maxAgentsPerOwner: l.maxAgentsPerOwner, deployBlock: l.deployBlock, sponsor: undefined }))]) {
    const [owner] = (await pc.readContract({ address: r.address, abi: r.abi, functionName: "status", args: [label] }).catch(() => [ZERO])) as [Address];
    if (owner !== ZERO) return r;
  }
  return cur;
}
const ZERO = "0x0000000000000000000000000000000000000000";
export const splitName = (name: string) => { const i = name.indexOf("."); return { label: name.slice(0, i), parent: name.slice(i + 1) }; };

/** One `createAgent` transaction; simulated from the owner so policy reverts (lease, cap, consent, taken) surface before signing. */
type CreateInput = { owner: Address; label: string; parent: string; agentKey: Address; mcpUrl: string; email: string; context: string; lease: number; consent: { expiresAt: bigint; signature: Hex } };
export const registrarCreateParams = (p: CreateInput) => ({ label: p.label, agentKey: p.agentKey, keys: ["agent-context", "agent-endpoint[mcp]", "email"], values: [p.context, p.mcpUrl, p.email], lease: BigInt(p.lease), consentExpiresAt: p.consent.expiresAt, consentSig: p.consent.signature });
export async function buildRegistrarCreateTx(pc: PublicClient, reg: Reg, p: CreateInput) {
  const params = { label: p.label, agentKey: p.agentKey, keys: ["agent-context", "agent-endpoint[mcp]", "email"], values: [p.context, p.mcpUrl, p.email], lease: BigInt(p.lease), consentExpiresAt: p.consent.expiresAt, consentSig: p.consent.signature };
  await pc.simulateContract({ address: reg.address, abi: reg.abi, functionName: "createAgent", args: [params], account: p.owner } as any);
  const tx: Tx = { label: `Create ${p.label}.${p.parent} via AgentflareRegistrar (resolver, records, ENSIP-28 proof, soulbound name, ${Math.round(p.lease / 86400)}-day lease, switched on)`, to: reg.address, data: encodeFunctionData({ abi: reg.abi, functionName: "createAgent", args: [params] }) };
  return tx;
}

export const registrarCall = (reg: Reg, fn: "renew" | "setGuardian" | "switchOff" | "switchOn", args: unknown[]): Hex => encodeFunctionData({ abi: reg.abi, functionName: fn, args } as any);

export interface Lease { managed: boolean; registrar: Address; resolver: Address | null; expiry: number; live: boolean; maxLease: number; guardians: Address[] }
/** Registrar state for `label`: whether it manages the name, the lease expiry and the current guardians (replayed from GuardianSet events). */
export async function readLease(pc: PublicClient, reg: Reg, label: string): Promise<Lease> {
  const [owner, resolver, , expiry, live] = (await pc.readContract({ address: reg.address, abi: reg.abi, functionName: "status", args: [label] })) as [Address, Address, Address, bigint, boolean];
  const managed = owner !== "0x0000000000000000000000000000000000000000";
  const g = new Map<string, boolean>();
  if (managed) {
    const logs = await pc.getLogs({ address: reg.address, event: parseAbiItem("event GuardianSet(string label, address indexed guardian, bool enabled)"), fromBlock: BigInt(reg.deployBlock) });
    for (const l of logs) if (l.args.label === label) g.set(getAddress(l.args.guardian!), !!l.args.enabled);
  }
  return { managed, registrar: reg.address, resolver: managed ? resolver : null, expiry: Number(expiry), live, maxLease: reg.maxLease, guardians: [...g].filter(([, on]) => on).map(([a]) => a as Address) };
}
