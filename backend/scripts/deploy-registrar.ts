// Deploys AgentflareRegistrar for a parent name, grants it ROLE_REGISTRAR|ROLE_RENEW on the parent's UserRegistry,
// and writes address + ABI to packages/ens/gen/agentflare.sepolia.json. Nothing is hard-coded: ENS addresses come
// from the deployment JSON and the parent's registry is read on-chain.
import fs from "node:fs";
import { createWalletClient, getAddress, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { contract, dnsEncode, makeClient } from "../src/ens/index";
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com", PARENT = process.env.PARENT ?? "agentflare.eth";
const MAX_LEASE = BigInt(process.env.MAX_LEASE ?? 365 * 86400), MAX_AGENTS = Number(process.env.MAX_AGENTS ?? 0);
const SPONSOR = getAddress(process.env.SPONSOR ?? "0x0000000000000000000000000000000000000000");
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), owner = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pc = makeClient(RPC), wc = createWalletClient({ account: owner, chain: sepolia, transport: http(RPC) });
const art = JSON.parse(fs.readFileSync("contracts/out/AgentflareRegistrar.sol/AgentflareRegistrar.json", "utf8"));
const eth = contract("ETHRegistry"), registry = getAddress((await pc.readContract({ ...eth, functionName: "getSubregistry", args: [PARENT.split(".")[0]] } as any)) as string);
// Doubled fees and the latest (not pending) nonce, so a stuck earlier deploy is replaced instead of queued behind.
const fees = await pc.estimateFeesPerGas(), gas = { maxFeePerGas: fees.maxFeePerGas * 2n, maxPriorityFeePerGas: fees.maxPriorityFeePerGas * 2n };
const nonce = await pc.getTransactionCount({ address: owner.address, blockTag: "latest" });
const hash = await wc.deployContract({ ...gas, nonce, abi: art.abi, bytecode: art.bytecode.object, args: [registry, contract("VerifiableFactory").address, contract("PermissionedResolverImpl").address, contract("UserRegistryImpl").address, dnsEncode(PARENT), MAX_LEASE, MAX_AGENTS, SPONSOR] });
const rc = await pc.waitForTransactionReceipt({ hash });
const registrar = getAddress(rc.contractAddress!);
console.log("registrar", registrar, hash);
await new Promise((r) => setTimeout(r, 5000));
const grantAbi = [{ type: "function", name: "grantRootRoles", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "bool" }], stateMutability: "nonpayable" }] as const;
const g = await wc.writeContract({ ...gas, nonce: nonce + 1, address: registry, abi: grantAbi, functionName: "grantRootRoles", args: [(1n << 0n) | (1n << 16n), registrar] });
await pc.waitForTransactionReceipt({ hash: g });
console.log("granted REGISTRAR|RENEW", g);
const out = "backend/src/ens/gen/agentflare.sepolia.json", cur = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { registrars: {} };
cur.abi = art.abi.filter((x: any) => x.type !== "constructor");
// Agents created by an earlier registrar stay managed by it.
const prev = cur.registrars[PARENT];
if (prev && prev.address !== registrar) (cur.legacy ??= {})[PARENT] = [{ address: prev.address, maxLease: prev.maxLease, maxAgentsPerOwner: prev.maxAgentsPerOwner, deployBlock: prev.deployBlock }, ...(cur.legacy?.[PARENT] ?? [])];
cur.registrars[PARENT] = { address: registrar, registry, maxLease: Number(MAX_LEASE), maxAgentsPerOwner: MAX_AGENTS, sponsor: SPONSOR, deployTx: hash, deployBlock: Number(rc.blockNumber) };
fs.writeFileSync(out, JSON.stringify(cur));
console.log("wrote", out);
