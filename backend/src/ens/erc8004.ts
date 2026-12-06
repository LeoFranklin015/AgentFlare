import { decodeEventLog, encodeFunctionData, getAddress, parseAbi, type Hex, type PublicClient } from "viem";
import { CHAIN } from "../constants";

/** The ERC-8004 IdentityRegistry on Sepolia (same address on every testnet). */
export const IDENTITY_REGISTRY = getAddress("0x8004A818BFB912233c491871b3d84c89A494BD9e");
export const AGENT_REGISTRY = `eip155:${CHAIN}:${IDENTITY_REGISTRY}`;

const abi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

/** ERC-7930 interoperable address of the registry: version 1, EIP-155 chain type, then chain id and address with their lengths. */
export function interopAddress(chainId: number, address: string): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = `0${ref}`;
  const len = (n: number) => n.toString(16).padStart(2, "0");
  return `0x00010000${len(ref.length / 2)}${ref}14${address.slice(2).toLowerCase()}`;
}

/** ENSIP-25 text record key linking an ENS name to its entry in the ERC-8004 registry. */
export const registrationKey = (agentId: string) => `agent-registration[${interopAddress(CHAIN, IDENTITY_REGISTRY)}][${agentId}]`;

export const registrationUri = (hostname: string) => `https://${hostname}/.well-known/agent-registration.json`;

export const registerCall = (hostname: string) => ({ to: IDENTITY_REGISTRY, data: encodeFunctionData({ abi, functionName: "register", args: [registrationUri(hostname)] }) });

/** The agent id minted by `hash`, when it registered `uri` to `owner` in the registry. */
export async function registeredId(pc: PublicClient, hash: Hex, owner: string, uri: string): Promise<string | null> {
  const receipt = await pc.getTransactionReceipt({ hash });
  for (const l of receipt.logs) {
    if (getAddress(l.address) !== IDENTITY_REGISTRY) continue;
    try {
      const e = decodeEventLog({ abi, data: l.data, topics: l.topics });
      if (e.eventName === "Registered" && e.args.owner.toLowerCase() === owner.toLowerCase() && e.args.agentURI === uri) return e.args.agentId.toString();
    } catch { /* another registry event */ }
  }
  return null;
}

/** The ERC-8004 registration file, built from the agent's ENS records. */
export const registrationFile = (p: { name: string; description?: string; image: string; mcp?: string; email: string; live: boolean; agentId: string | null }) => ({
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
  name: p.name,
  description: p.description ?? `${p.name}, an Agentflare agent`,
  image: p.image,
  services: [
    ...(p.mcp ? [{ name: "MCP", endpoint: p.mcp, version: "2025-06-18" }] : []),
    { name: "ENS", endpoint: p.name, version: "v1" },
    { name: "email", endpoint: p.email },
  ],
  x402Support: false,
  active: p.live,
  registrations: p.agentId ? [{ agentId: Number(p.agentId), agentRegistry: AGENT_REGISTRY }] : [],
  supportedTrust: [],
});
