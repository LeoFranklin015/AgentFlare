// Registers the demo shop's ENS name (hoodiehut.eth) with a resolver holding its records and an ENSIP-28 proof for the shop's signing key.
import fs from "node:fs";
import { createWalletClient, encodeFunctionData, getAddress, http, keccak256, namehash, toHex, zeroAddress, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { accountSetters, consentTypedData, verifyAccounts } from "../packages/ens/accounts";
import { RESOLVER_ADMIN_ROLES } from "../packages/ens/create";
import { contract, makeClient, resolveTexts, resolverAbi } from "../packages/ens/index";
const RPC = "https://ethereum-sepolia-rpc.publicnode.com", LABEL = process.env.SHOP_LABEL ?? "hoodiehut", NAME = `${LABEL}.eth`, STATE = ".secrets/shop.json";
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pc = makeClient(RPC), wc = createWalletClient({ account: owner, chain: sepolia, transport: http(RPC) });
const st: any = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {};
const save = () => fs.writeFileSync(STATE, JSON.stringify(st, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2), { mode: 0o600 });
st.shopKey ??= generatePrivateKey(); save();
const shop = privateKeyToAccount(st.shopKey);
async function send(label: string, c: { address: Address; abi: any }, functionName: string, args: unknown[]) {
  for (let i = 0; ; i++) {
    try {
      const { request, result } = await pc.simulateContract({ ...c, functionName, args, account: owner } as any);
      const hash = await wc.writeContract(request as any); const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error(`${label} reverted`); console.log(`  ✓ ${label} ${hash}`); return result;
    } catch (e: any) { if (i >= 2 || /revert/i.test(e.message)) throw e; console.log(`  retry ${label}: ${e.shortMessage ?? e.message}`); await new Promise((r) => setTimeout(r, 6000)); }
  }
}
const factory = contract("VerifiableFactory"), impl = contract("PermissionedResolverImpl"), registrar = contract("ETHRegistrar"), usdc = contract("MockUSDC");
const read = (c: any, fn: string, args: unknown[] = []) => pc.readContract({ ...c, functionName: fn, args } as any) as Promise<any>;
console.log(`shop ${NAME} signing key ${shop.address}`);
if (!st.resolver) {
  const node = namehash(NAME), expiresAt = BigInt(Math.floor(Date.now() / 1000) + 180 * 86400);
  const sig = await shop.signTypedData(consentTypedData(NAME, 11155111, 11155111, shop.address, expiresAt));
  const t = (k: string, v: string) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [node, k, v] });
  const setters = [t("description", "Hoodie Hut: fictional demo shop for Agentflare (no real orders or payments)"), t("url", "https://shop.leofranklin.me"), t("email", "shop@agents.leofranklin.me"), t("agent-endpoint[mcp]", "https://shop.leofranklin.me/mcp"),
    encodeFunctionData({ abi: resolverAbi, functionName: "setAddr", args: [node, shop.address] }), ...accountSetters(NAME, 11155111, shop.address, expiresAt, sig)];
  st.resolver = getAddress(await send("deploy shop resolver", factory, "deployProxy", [impl.address, BigInt(keccak256(toHex(`${NAME}:${Date.now()}`))), encodeFunctionData({ abi: impl.abi, functionName: "initialize", args: [owner.address, RESOLVER_ADMIN_ROLES, setters] })]) as Address); save();
}
if (!st.registered) {
  if (!(await read(registrar, "isAvailable", [LABEL]))) throw new Error(`${NAME} not available`);
  const duration = 365n * 86400n, [base, premium] = await read(registrar, "getRegisterPrice", [LABEL, duration, usdc.address]), price = base + premium;
  if ((await read(usdc, "balanceOf", [owner.address])) < price) await send("mint MockUSDC", usdc, "mint", [owner.address, price * 2n]);
  if ((await read(usdc, "allowance", [owner.address, registrar.address])) < price) await send("approve MockUSDC", usdc, "approve", [registrar.address, price]);
  st.secret ??= keccak256(toHex(`${Date.now()}-${Math.random()}`)); save();
  const args = [LABEL, owner.address, st.secret, zeroAddress, st.resolver, duration] as const, ref = "0x" + "00".repeat(32);
  const c = await read(registrar, "makeCommitment", [...args, ref]);
  if ((await read(registrar, "commitmentAt", [c])) === 0n) await send("commit", registrar, "commit", [c]);
  const wait = Number(await read(registrar, "MIN_COMMITMENT_AGE")) + 15; console.log(`  … waiting ${wait}s`); await new Promise((r) => setTimeout(r, wait * 1000));
  await send(`register ${NAME}`, registrar, "register", [...args, usdc.address, ref]); st.registered = true; save();
}
console.log("records:", JSON.stringify(await resolveTexts(pc, NAME, ["description", "url", "email", "agent-endpoint[mcp]"], "")));
console.log("accounts:", JSON.stringify(await verifyAccounts(pc, NAME, 11155111, "")));
