"use client";
import { createPublicClient, http, type EIP1193Provider } from "viem";
import { sepolia } from "viem/chains";
import type { Hex, Tx } from "./types";

const sepoliaClient = createPublicClient({ chain: sepolia, transport: http("https://ethereum-sepolia-rpc.publicnode.com") });

/** The browser wallet (MetaMask or similar) that owns a name being imported. */
function injected(): EIP1193Provider {
  const eth = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
  if (!eth) throw new Error("No browser wallet found. Install MetaMask or open this page in a wallet browser.");
  return eth;
}

export async function connectInjected(): Promise<Hex> {
  const eth = injected();
  const [account] = (await eth.request({ method: "eth_requestAccounts" })) as Hex[];
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] }); }
  catch { throw new Error("Switch your wallet to Sepolia and try again"); }
  return account;
}

/** Sends a transaction from the browser wallet on Sepolia and waits for it to succeed. */
export async function sendInjected(tx: Tx): Promise<Hex> {
  const hash = (await injected().request({ method: "eth_sendTransaction", params: [{ from: tx.from!, to: tx.to, data: tx.data }] })) as Hex;
  const r = await sepoliaClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}
