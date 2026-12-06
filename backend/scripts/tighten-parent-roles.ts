// Leaves one registrar able to create agents under a parent: earlier registrars keep only ROLE_RENEW (for their
// agents' leases) and any other account holding ROLE_REGISTRAR on the parent's registry loses it and ROLE_RENEW.
import fs from "node:fs";
import { createWalletClient, getAddress, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { contract, makeClient } from "../src/ens/index";
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com", PARENT = process.env.PARENT ?? "agentflare.eth";
const STRAY = (process.env.STRAY ?? "").split(",").filter(Boolean).map((a) => getAddress(a));
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pc = makeClient(RPC), wc = createWalletClient({ account: owner, chain: sepolia, transport: http(RPC) });
const cfg = JSON.parse(fs.readFileSync("backend/src/ens/gen/agentflare.sepolia.json", "utf8"));
const registry = getAddress(cfg.registrars[PARENT].registry), abi = contract("UserRegistryImpl").abi;
const REGISTRAR = 1n << 0n, RENEW = 1n << 16n;
const revoke = async (who: Address, roles: bigint) => {
  const held = (await pc.readContract({ address: registry, abi, functionName: "roles", args: [0n, who] } as any)) as bigint;
  if (!(held & roles)) return console.log(`  - ${who} holds none of these roles`);
  const hash = await wc.writeContract({ address: registry, abi, functionName: "revokeRootRoles", args: [held & roles, who] } as any);
  await pc.waitForTransactionReceipt({ hash });
  console.log(`  ✓ revoked roles ${(held & roles).toString(16)} from ${who}`, hash);
};
for (const l of cfg.legacy?.[PARENT] ?? []) await revoke(getAddress(l.address), REGISTRAR);
for (const a of STRAY) await revoke(a, REGISTRAR | RENEW);
