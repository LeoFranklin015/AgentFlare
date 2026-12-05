// ENSv2 Sepolia step 0: register <PARENT>.eth with a UserRegistry, create <AGENT>.<PARENT>.eth
// with a PermissionedResolver, then prove the agent-status role kill switch and data-only
// connection-name resolution through the Universal Resolver. Resumable via .secrets/step0.json.
import fs from "node:fs";
import path from "node:path";
import {
  type Abi, type Address, type Hex, concat, createPublicClient, createWalletClient, decodeFunctionResult,
  encodeAbiParameters, encodeFunctionData, getAddress, http, keccak256, namehash, stringToBytes, toHex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

const DEP = process.env.ENSV2_DEPLOYMENTS ?? path.join(process.env.HOME!, "repos/contracts-v2/contracts/deployments/sepolia");
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const PARENT = process.env.PARENT_LABEL ?? "agentflare";
const AGENT = process.env.AGENT_LABEL ?? "research";
const APP = process.env.APP_LABEL ?? "claude";
const STATE = path.resolve(process.env.STEP0_STATE ?? ".secrets/step0.json");

const dep = (n: string) => {
  const j = JSON.parse(fs.readFileSync(path.join(DEP, `${n}.json`), "utf8"));
  return { address: getAddress(j.address), abi: j.abi as Abi };
};
const factory = dep("VerifiableFactory");
const registrar = dep("ETHRegistrar");
const ethRegistry = dep("ETHRegistry");
const usdc = dep("MockUSDC");
const userRegistryImpl = dep("UserRegistryImpl");
const resolverImpl = dep("PermissionedResolverImpl");
// The canonical top URP (UpgradableUniversalResolverProxy) on Sepolia still fronts an older
// implementation whose root registry is not this deployment's RootRegistry, so resolve through
// this deployment's UniversalResolverV2 unless overridden.
const ur = { address: getAddress(process.env.UNIVERSAL_RESOLVER ?? dep("UniversalResolverV2").address), abi: dep("UniversalResolverV2").abi };

// RegistryRolesLib / PermissionedResolverLib
const R = {
  REGISTRAR: 1n << 0n, SET_PARENT: 1n << 8n, UNREGISTER: 1n << 12n, RENEW: 1n << 16n,
  SET_SUBREGISTRY: 1n << 20n, SET_RESOLVER: 1n << 24n, CAN_TRANSFER_ADMIN: (1n << 28n) << 128n, UPGRADE: 1n << 124n,
};
const withAdmin = (...r: bigint[]) => r.reduce((a, b) => a | b | (b << 128n), 0n);
const REGISTRY_ROOT_ROLES = withAdmin(R.REGISTRAR, R.SET_PARENT, R.UNREGISTER, R.RENEW, R.SET_SUBREGISTRY, R.SET_RESOLVER, R.UPGRADE);
const SUBNAME_ROLES = withAdmin(R.SET_SUBREGISTRY, R.SET_RESOLVER) | R.CAN_TRANSFER_ADMIN;
const ROLE_SET_TEXT = 1n << 4n;
const RESOLVER_ADMIN_ROLES = withAdmin(1n << 0n, 1n << 4n, 1n << 8n, 1n << 12n, 1n << 16n, 1n << 20n, 1n << 24n, 1n << 28n, 1n << 32n, 1n << 36n, 1n << 124n);

export const dnsEncode = (name: string): Hex =>
  concat([...name.split(".").filter(Boolean).flatMap((l) => { const b = stringToBytes(l); return [toHex(b.length, { size: 1 }), toHex(b)]; }), "0x00"]);
export const textResource = (name: string, key: string) =>
  BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [namehash(name), keccak256(stringToBytes(key))])));

const rawKey = (process.env.SEPOLIA_TEST_PRIVATE_KEY ?? "").trim();
const owner = privateKeyToAccount((rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`) as Hex);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) });
const wallet = createWalletClient({ chain: sepolia, transport: http(RPC), account: owner });

type State = Record<string, any>;
const state: State = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {};
const save = () => { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(state, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2), { mode: 0o600 }); };
if (!state.agentKey) { state.agentKey = generatePrivateKey(); save(); }
const agent = privateKeyToAccount(state.agentKey);

async function send(label: string, c: { address: Address; abi: Abi }, functionName: string, args: unknown[]) {
  const { request, result } = await pub.simulateContract({ address: c.address, abi: c.abi, functionName, args, account: owner } as any);
  const hash = await wallet.writeContract(request as any);
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`${label} reverted ${hash}`);
  console.log(`  ✓ ${label}  ${hash}  gas=${rc.gasUsed}`);
  return result;
}
const read = (c: { address: Address; abi: Abi }, functionName: string, args: unknown[] = []) =>
  pub.readContract({ address: c.address, abi: c.abi, functionName, args } as any) as Promise<any>;
async function step(key: string, fn: () => Promise<any>) {
  if (state[key] !== undefined) return state[key];
  state[key] = (await fn()) ?? true; save(); return state[key];
}
async function urText(name: string, key: string): Promise<string> {
  const data = encodeFunctionData({ abi: resolverImpl.abi, functionName: "text", args: [namehash(name), key] });
  try {
    const [res] = (await read(ur, "resolve", [dnsEncode(name), data])) as [Hex, Address];
    return decodeFunctionResult({ abi: resolverImpl.abi, functionName: "text", data: res }) as string;
  } catch (e: any) { return `<revert: ${e.shortMessage ?? e.message}>`; }
}
const canAgentWriteStatus = (resolver: Address, name: string) =>
  pub.simulateContract({ address: resolver, abi: resolverImpl.abi, functionName: "setText", args: [namehash(name), "agent-status", "active"], account: agent.address } as any)
    .then(() => true, () => false);

const parentName = `${PARENT}.eth`, agentName = `${AGENT}.${parentName}`, appName = `${APP}.${agentName}`;
const salt = () => BigInt(keccak256(toHex(`${Date.now()}-${Math.random()}`)));

async function main() {
  console.log(`owner ${owner.address}  agent key ${agent.address}  UR ${ur.address}`);

  const userRegistry = await step("userRegistry", () => send("deploy UserRegistry", factory, "deployProxy",
    [userRegistryImpl.address, salt(), encodeFunctionData({ abi: userRegistryImpl.abi, functionName: "initialize", args: [owner.address, REGISTRY_ROOT_ROLES] })]));

  await step("parentRegistered", async () => {
    if (!(await read(registrar, "isAvailable", [PARENT]))) throw new Error(`${parentName} is not available`);
    const duration = 365n * 86400n;
    const [base, premium] = await read(registrar, "getRegisterPrice", [PARENT, duration, usdc.address]);
    const price = (base as bigint) + (premium as bigint);
    if ((await read(usdc, "balanceOf", [owner.address])) < price) await send("mint MockUSDC", usdc, "mint", [owner.address, price * 2n]);
    if ((await read(usdc, "allowance", [owner.address, registrar.address])) < price) await send("approve MockUSDC", usdc, "approve", [registrar.address, price]);
    state.commitSecret ??= keccak256(toHex(`${Date.now()}-${Math.random()}`)); save();
    const args = [PARENT, owner.address, state.commitSecret, userRegistry, "0x0000000000000000000000000000000000000000", duration] as const;
    const commitment = await read(registrar, "makeCommitment", [...args, "0x" + "00".repeat(32)]);
    if ((await read(registrar, "commitmentAt", [commitment])) === 0n) await send("commit", registrar, "commit", [commitment]);
    const wait = Number(await read(registrar, "MIN_COMMITMENT_AGE")) + 15;
    console.log(`  … waiting ${wait}s for commitment`); await new Promise((r) => setTimeout(r, wait * 1000));
    await send(`register ${parentName}`, registrar, "register", [...args, usdc.address, "0x" + "00".repeat(32)]);
  });

  const reg = { address: getAddress(userRegistry), abi: userRegistryImpl.abi };
  await step("parentLinked", () => send("UserRegistry.setParent", reg, "setParent", [ethRegistry.address, PARENT]));
  if (process.env.PARENT_ONLY) { console.log(`${parentName} registered with UserRegistry ${userRegistry}`); return; }

  const agentResolver = await step("agentResolver", () => {
    const node = namehash(agentName);
    const set = (k: string, v: string) => encodeFunctionData({ abi: resolverImpl.abi, functionName: "setText", args: [node, k, v] });
    const setters = [
      set("agent-status", "active"),
      set("agent-context", `Agentflare agent ${agentName}`),
      set("agent-endpoint[mcp]", `https://${AGENT}--${PARENT}.leofranklin.me/mcp`),
      encodeFunctionData({ abi: resolverImpl.abi, functionName: "setAddr", args: [node, agent.address] }),
    ];
    return send("deploy agent PermissionedResolver (+records)", factory, "deployProxy",
      [resolverImpl.address, salt(), encodeFunctionData({ abi: resolverImpl.abi, functionName: "initialize", args: [owner.address, RESOLVER_ADMIN_ROLES, setters] })]);
  });
  const res = { address: getAddress(agentResolver), abi: resolverImpl.abi };

  await step("agentRegistered", async () => {
    const expiry: bigint = await read(ethRegistry, "findExpiry", [PARENT]);
    const exp = expiry && expiry > 0n ? expiry : BigInt(Math.floor(Date.now() / 1000) + 300 * 86400);
    return send(`register ${agentName}`, reg, "register", [AGENT, owner.address, "0x0000000000000000000000000000000000000000", res.address, SUBNAME_ROLES, exp]);
  });

  await step("appRecords", () => send(`setText ${appName} (data-only)`, res, "multicall", [[
    encodeFunctionData({ abi: res.abi, functionName: "setText", args: [namehash(appName), "agentflare-app", "Claude"] }),
    encodeFunctionData({ abi: res.abi, functionName: "setText", args: [namehash(appName), "agentflare-scopes", "inbox.read,inbox.send,profile.read"] }),
  ]]));

  const resource = textResource(agentName, "agent-status");
  const has = () => read(res, "hasRoles", [resource, ROLE_SET_TEXT, agent.address]);
  const report = async (tag: string) => console.log(`  [${tag}] hasRoles=${await has()} agentCanWrite=${await canAgentWriteStatus(res.address, agentName)}`);

  console.log("\nUniversal Resolver reads:");
  console.log(`  findResolver(${agentName}) =`, (await read(ur, "findResolver", [dnsEncode(agentName)]))[0]);
  console.log(`  findResolver(${appName}) =`, (await read(ur, "findResolver", [dnsEncode(appName)]))[0]);
  for (const [n, k] of [[agentName, "agent-status"], [agentName, "agent-endpoint[mcp]"], [appName, "agentflare-scopes"], [appName, "agentflare-app"]])
    console.log(`  text(${n}, ${k}) = ${await urText(n, k)}`);

  console.log("\nKill switch:");
  await report("before grant");
  if (!(await has())) await send("authorizeTextRoles grant", res, "authorizeTextRoles", [dnsEncode(agentName), "agent-status", agent.address, true]);
  await report("granted");
  await send("authorizeTextRoles revoke", res, "authorizeTextRoles", [dnsEncode(agentName), "agent-status", agent.address, false]);
  await report("revoked");
  await send("authorizeTextRoles re-grant", res, "authorizeTextRoles", [dnsEncode(agentName), "agent-status", agent.address, true]);
  await report("re-granted");
  console.log(`\nuserRegistry=${userRegistry} agentResolver=${agentResolver}`);
}
main().catch((e) => { console.error(e.shortMessage ?? e); process.exit(1); });
