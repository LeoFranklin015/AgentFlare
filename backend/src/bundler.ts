import { decodeFunctionData, getAddress, keccak256, parseAbi, toFunctionSelector, toHex, type Abi, type Hex } from "viem";
import cfg from "./ens/gen/agentflare.sepolia.json";
import { contract, resolverAbi } from "./ens/index";
import { type Env, json } from "./env";

/** JAW's JustaPermissionManager, an owner of every JAW account. */
export const PERMISSIONS_MANAGER = "0xf1b40E3D5701C04d86F7828f0EB367B9C90901D8";
const ANY_TARGET = "0x3232323232323232323232323232323232323232";
const ZERO = "0x0000000000000000000000000000000000000000";
const POLICY = "sp_hesitant_dreadnoughts";
const sel = (abi: Abi, name: string) => {
  const f = (abi as any[]).find((x) => x.type === "function" && x.name === name);
  if (!f) throw new Error(`no ${name} in ABI`);
  return toFunctionSelector(f);
};

/** Calls the console's JAW session key may make as the owner's account; resolver and registry setters only reach ENSv2 proxies. */
export function sessionScope() {
  const c = cfg as any, regAbi = c.abi as Abi, checker = getAddress(c.checker.address);
  const registrars = new Set<string>();
  for (const r of Object.values(c.registrars ?? {}) as any[]) registrars.add(getAddress(r.address));
  for (const list of Object.values(c.legacy ?? {}) as any[][]) for (const r of list) registrars.add(getAddress(r.address));
  const calls: { target: string; selector: Hex; checker: string }[] = [];
  for (const target of [...registrars].sort()) for (const f of ["createAgent", "switchOff", "switchOn", "renew", "setGuardian"]) calls.push({ target, selector: sel(regAbi, f), checker: ZERO });
  const factory = contract("VerifiableFactory");
  calls.push({ target: getAddress(factory.address), selector: sel(factory.abi as Abi, "deployProxy"), checker: ZERO });
  for (const f of ["multicall", "setText", "setAddress", "setData", "grantSetterRoles", "revokeRoles"]) calls.push({ target: ANY_TARGET, selector: sel(resolverAbi as Abi, f), checker });
  for (const f of ["register", "setParent", "revokeRootRoles"]) calls.push({ target: ANY_TARGET, selector: sel(contract("UserRegistryImpl").abi as Abi, f), checker });
  return { chainId: 11155111, manager: PERMISSIONS_MANAGER, calls, version: keccak256(toHex(JSON.stringify(calls))).slice(0, 18) };
}

const accountAbi = parseAbi(["function execute(address target, uint256 value, bytes data)", "struct Call { address target; uint256 value; bytes data; }", "function executeBatch(Call[] calls)"]);
export const managerAbi = parseAbi([
  "struct CallPermission { address target; bytes4 selector; address checker; }",
  "struct SpendLimit { address token; uint160 allowance; uint8 unit; uint16 multiplier; }",
  "struct Permission { address account; address spender; uint48 start; uint48 end; uint256 salt; CallPermission[] calls; SpendLimit[] spends; }",
  "struct Call { address target; uint256 value; bytes data; }",
  "function executeBatch(Permission permission, Call[] calls)",
  "function isApproved(Permission permission) view returns (bool)",
]);

/** True when every call in the user op runs a JAW permission of `owner` through the Permissions Manager, with no value. */
export function sponsorable(callData: Hex, owner: string) {
  try {
    const d = decodeFunctionData({ abi: accountAbi, data: callData });
    const calls = d.functionName === "execute" ? [{ target: d.args[0], value: d.args[1], data: d.args[2] }] : (d.args[0] as any[]);
    return calls.length > 0 && calls.every((c) => {
      if (getAddress(c.target) !== PERMISSIONS_MANAGER || c.value !== 0n) return false;
      const m = decodeFunctionData({ abi: managerAbi, data: c.data });
      return m.functionName === "executeBatch" && getAddress((m.args[0] as any).account) === getAddress(owner);
    });
  } catch { return false; }
}

const READ = new Set(["eth_chainId", "eth_supportedEntryPoints", "eth_getUserOperationReceipt", "eth_getUserOperationByHash", "pimlico_getUserOperationGasPrice"]);
const WITH_OP = new Set(["eth_estimateUserOperationGas", "eth_sendUserOperation", "pm_getPaymasterStubData", "pm_getPaymasterData"]);

/** Sepolia bundler and paymaster for the console's JAW session key: forwards to Pimlico with the sponsorship policy, for the signed-in owner's permission calls only. */
export async function bundler(req: Request, env: Env, owner: string) {
  if (!env.PIMLICO_API_KEY) return json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "bundler not configured" } }, 503);
  const body = (await req.json().catch(() => null)) as any;
  const id = body?.id ?? null, method = String(body?.method ?? ""), params = Array.isArray(body?.params) ? [...body.params] : [];
  const fail = (message: string) => json({ jsonrpc: "2.0", id, error: { code: -32602, message } });
  if (!READ.has(method) && !WITH_OP.has(method)) return fail(`${method} is not allowed`);
  if (WITH_OP.has(method)) {
    if (!sponsorable(params[0]?.callData, owner)) return fail("only wallet permission calls for the signed-in account are sponsored");
    if (method.startsWith("pm_")) params[3] = { sponsorshipPolicyId: POLICY };
  }
  const r = await fetch(`https://api.pimlico.io/v2/11155111/rpc?apikey=${env.PIMLICO_API_KEY}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
}
