// Gives a .eth name owned by the test wallet a UserRegistry on the ENSv2 deployment in packages/ens/gen:
// registers the name first if it is free, deploys the registry through VerifiableFactory, sets the
// registry's canonical parent and points the name at it. Usage: PARENT=agentflare.eth npx tsx scripts/parent-registry.ts
import { createWalletClient, getAddress, http, keccak256, labelhash, toHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { contract, makeClient } from "../packages/ens/index";
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com", PARENT = process.env.PARENT ?? "agentflare.eth", LABEL = PARENT.split(".")[0];
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pc = makeClient(RPC), wc = createWalletClient({ account: owner, chain: sepolia, transport: http(RPC) });
const eth = contract("ETHRegistry"), factory = contract("VerifiableFactory"), userImpl = contract("UserRegistryImpl"), registrar = contract("ETHRegistrar"), usdc = contract("MockUSDC");
const withAdmin = (...r: bigint[]) => r.reduce((a, b) => a | b | (b << 128n), 0n);
// RegistryRolesLib: registrar, register-reserved, set-parent, unregister, renew, set-subregistry, set-resolver, set-uri, upgrade; plus can-transfer-admin.
const OWNER_ROLES = withAdmin(1n << 0n, 1n << 4n, 1n << 8n, 1n << 12n, 1n << 16n, 1n << 20n, 1n << 24n, 1n << 36n, 1n << 124n) | ((1n << 28n) << 128n);
const read = (c: any, fn: string, args: unknown[] = []) => pc.readContract({ ...c, functionName: fn, args } as any) as Promise<any>;
async function send(label: string, c: { address: Address; abi: any }, functionName: string, args: unknown[]) {
  for (let i = 0; ; i++) {
    try {
      const { request, result } = await pc.simulateContract({ ...c, functionName, args, account: owner } as any);
      const hash = await wc.writeContract(request as any); const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error(`${label} reverted`); console.log(`  ✓ ${label} ${hash}`); await new Promise((r) => setTimeout(r, 4000)); return result;
    } catch (e: any) { if (i >= 3 || /revert/i.test(e.message)) throw e; console.log(`  retry ${label}: ${e.shortMessage ?? e.message}`); await new Promise((r) => setTimeout(r, 8000)); }
  }
}
const current = getAddress(await read(eth, "getSubregistry", [LABEL]));
if (current !== zeroAddress) { console.log(`${PARENT} already has subregistry ${current}`); process.exit(0); }
const registry = getAddress(await send(`deploy UserRegistry for ${PARENT}`, factory, "deployProxy", [userImpl.address, BigInt(keccak256(toHex(`${PARENT}:${Date.now()}`))),
  (await import("viem")).encodeFunctionData({ abi: userImpl.abi, functionName: "initialize", args: [[{ account: owner.address, roleBitmap: OWNER_ROLES }]] })]) as Address);
await send("setParent", { address: registry, abi: userImpl.abi }, "setParent", [eth.address, LABEL]);
const ownerNow = (await read(eth, "findOwner", [LABEL]).catch(() => zeroAddress)) as Address;
if (ownerNow === zeroAddress) {
  const duration = 365n * 86400n, [base, premium] = await read(registrar, "getRegisterPrice", [LABEL, duration, usdc.address]), price = base + premium;
  if ((await read(usdc, "balanceOf", [owner.address])) < price) await send("mint MockUSDC", usdc, "mint", [owner.address, price * 2n]);
  if ((await read(usdc, "allowance", [owner.address, registrar.address])) < price) await send("approve MockUSDC", usdc, "approve", [registrar.address, price]);
  const secret = keccak256(toHex(`${PARENT}-${Date.now()}-${Math.random()}`)), ref = `0x${"00".repeat(32)}` as Hex;
  const args = [LABEL, owner.address, secret, registry, zeroAddress, duration] as const;
  await send("commit", registrar, "commit", [await read(registrar, "makeCommitment", [...args, ref])]);
  const wait = Number(await read(registrar, "MIN_COMMITMENT_AGE")) + 15; console.log(`  … waiting ${wait}s`); await new Promise((r) => setTimeout(r, wait * 1000));
  await send(`register ${PARENT}`, registrar, "register", [...args, usdc.address, ref]);
} else {
  if (getAddress(ownerNow) !== owner.address) throw new Error(`${PARENT} is owned by ${ownerNow}`);
  await send("setSubregistry", eth, "setSubregistry", [BigInt(labelhash(LABEL)), registry]);
}
console.log(`${PARENT} subregistry`, getAddress(await read(eth, "getSubregistry", [LABEL])));
