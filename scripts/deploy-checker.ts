// Deploys ENSProxyChecker for the VerifiableFactory proxy implementation and records it in
// packages/ens/gen/agentflare.sepolia.json, where the console's JAW session permission reads it.
import fs from "node:fs";
import { createWalletClient, getAddress, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { makeClient } from "../packages/ens/index";
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const raw = process.env.SEPOLIA_TEST_PRIVATE_KEY!.trim(), deployer = privateKeyToAccount((raw.startsWith("0x") ? raw : `0x${raw}`) as Hex);
const pc = makeClient(RPC), wc = createWalletClient({ account: deployer, chain: sepolia, transport: http(RPC) });
const PROXY_IMPL = getAddress(process.env.PROXY_IMPL ?? "0xC41576B4B809B99CF0fF2e5B41b4F147cd9b6BDd");
const art = JSON.parse(fs.readFileSync("contracts/out/ENSProxyChecker.sol/ENSProxyChecker.json", "utf8"));
const hash = await wc.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [PROXY_IMPL] });
const checker = getAddress((await pc.waitForTransactionReceipt({ hash })).contractAddress!);
console.log("checker", checker, hash);
const out = "packages/ens/gen/agentflare.sepolia.json", cur = JSON.parse(fs.readFileSync(out, "utf8"));
cur.checker = { address: checker, proxyImpl: PROXY_IMPL, deployTx: hash };
fs.writeFileSync(out, JSON.stringify(cur));
