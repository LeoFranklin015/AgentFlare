import { createWalletClient, decodeAbiParameters, getAddress, http, isErc6492Signature, parseErc6492Signature } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { JAW_FACTORY } from "../constants";
import { type Env, hashToken, now } from "../env";
import { client } from "../gate";

/** The owner address of a console session token, or null. */
export async function session(req: Request, env: Env): Promise<string | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const t = await env.DB.prepare("SELECT client_id FROM tokens WHERE token_hash = ? AND kind = 'session' AND expires_at > ?").bind(await hashToken(env, m[1]), now()).first<{ client_id: string }>();
  return t?.client_id ?? null; // client_id holds the owner address for console sessions
}

/** Deploys a signed-in JAW account on Sepolia from its ERC-6492 factory data, paid by the sponsor, so its owner actions skip a deploy in their first user operation. */
export async function deployJawAccount(env: Env, account: string, signature: `0x${string}`) {
  if (!env.SPONSOR_KEY || !isErc6492Signature(signature)) return;
  const { address: factory, data } = parseErc6492Signature(signature), pc = client(env);
  if (!factory || !data || getAddress(factory) !== JAW_FACTORY) return;
  if (((await pc.getCode({ address: account as `0x${string}` })) ?? "0x") !== "0x") return;
  const sponsor = privateKeyToAccount(env.SPONSOR_KEY as `0x${string}`), r = await pc.call({ account: sponsor, to: factory, data });
  if (!r.data || getAddress(decodeAbiParameters([{ type: "address" }], r.data)[0]) !== getAddress(account)) return;
  await createWalletClient({ account: sponsor, chain: sepolia, transport: http(env.SEPOLIA_RPC_URL) }).sendTransaction({ to: factory, data });
}
