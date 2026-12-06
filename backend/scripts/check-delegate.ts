// Registers a fresh .eth name with no subregistry from the test wallet, runs the delegation transactions Agentflare
// gives an importing owner, and checks the operator can register a subname under it.
import { createWalletClient, getAddress, http, keccak256, toHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { contract, makeClient } from "../src/ens/index";
import { buildDelegateTxs, hasRootRoles, OPERATOR_ROLES, subregistryOf } from "../src/ens/delegate";
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const operator = privateKeyToAccount(keccak256(toHex(`operator:${Date.now()}`)));
const pc = makeClient(RPC), wc = createWalletClient({ account: owner, chain: sepolia, transport: http(RPC) });
const registrar = contract("ETHRegistrar"), usdc = contract("MockUSDC");
const read = (c: any, fn: string, args: unknown[] = []) => pc.readContract({ ...c, functionName: fn, args } as any) as Promise<any>;
const send = async (to: Address, data: Hex, label: string) => {
  const hash = await wc.sendTransaction({ to, data }); const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} reverted`); console.log(`  ✓ ${label}`); await new Promise((r) => setTimeout(r, 3000));
};
const write = async (c: any, fn: string, args: unknown[]) => { const { request } = await pc.simulateContract({ ...c, functionName: fn, args, account: owner } as any); const h = await wc.writeContract(request as any); await pc.waitForTransactionReceipt({ hash: h }); await new Promise((r) => setTimeout(r, 3000)); };

const LABEL = `afimport${Date.now().toString(36)}`, NAME = `${LABEL}.eth`, duration = 365n * 86400n;
const [base, premium] = await read(registrar, "getRegisterPrice", [LABEL, duration, usdc.address]), price = base + premium;
if ((await read(usdc, "balanceOf", [owner.address])) < price) await write(usdc, "mint", [owner.address, price * 2n]);
if ((await read(usdc, "allowance", [owner.address, registrar.address])) < price) await write(usdc, "approve", [registrar.address, price * 10n]);
const secret = keccak256(toHex(`${NAME}-${Math.random()}`)), ref = `0x${"00".repeat(32)}` as Hex, args = [LABEL, owner.address, secret, zeroAddress, zeroAddress, duration] as const;
await write(registrar, "commit", [await read(registrar, "makeCommitment", [...args, ref])]);
const wait = Number(await read(registrar, "MIN_COMMITMENT_AGE")) + 15; console.log(`registering ${NAME}, waiting ${wait}s`); await new Promise((r) => setTimeout(r, wait * 1000));
await write(registrar, "register", [...args, usdc.address, ref]);
console.log("subregistry before:", await subregistryOf(pc, NAME));

for (const t of await buildDelegateTxs(pc, { name: NAME, sub: null, owner: owner.address, operator: operator.address })) await send(t.to, t.data, t.label);
const sub = await subregistryOf(pc, NAME);
console.log("subregistry after:", sub, "operator registrar role:", await hasRootRoles(pc, sub!, OPERATOR_ROLES.registrar, operator.address), "owner admin:", await hasRootRoles(pc, sub!, OPERATOR_ROLES.registrar << 128n, owner.address));
const { request } = await pc.simulateContract({ address: getAddress(sub!), abi: contract("UserRegistryImpl").abi, functionName: "register", args: ["probe", owner.address, zeroAddress, zeroAddress, 0n, BigInt(Math.floor(Date.now() / 1000) + 86400)], account: operator.address } as any).then((x) => ({ request: x.request }));
console.log("operator can register a subname (simulated):", !!request);
