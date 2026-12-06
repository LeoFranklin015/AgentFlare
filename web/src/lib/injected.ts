"use client";
import { useEffect, useState } from "react";
import { createPublicClient, http, type EIP1193Provider } from "viem";
import { sepolia } from "viem/chains";
import { api } from "./api";
import type { Hex, Tx } from "./types";

const SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const SEPOLIA_HEX = "0xaa36a7";
const sepoliaClient = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC) });

/** A wallet the owner can connect: one announced by the browser (EIP-6963), or WalletConnect through Reown. */
export interface WalletOption { id: string; name: string; icon?: string; provider: () => Promise<EIP1193Provider> }
type Announce = CustomEvent<{ info: { name: string; icon: string; rdns: string }; provider: EIP1193Provider }>;

const WALLETCONNECT_ICON = "/brands/walletconnect.svg";
let active: EIP1193Provider | null = null;
let reown: Promise<EIP1193Provider> | null = null;

function legacy(): EIP1193Provider | undefined {
  return (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
}

/** WalletConnect via Reown's modal (QR code and mobile wallets), loaded only when picked. */
function walletConnect(projectId: string): Promise<EIP1193Provider> {
  reown ??= import("@walletconnect/ethereum-provider")
    .then(({ EthereumProvider }) => EthereumProvider.init({
      projectId,
      chains: [sepolia.id],
      rpcMap: { [sepolia.id]: SEPOLIA_RPC },
      showQrModal: true,
      metadata: { name: "Agentflare", description: "The network layer for agents", url: location.origin, icons: [`${location.origin}/logo.png`] },
    }))
    .then(async (p) => {
      if (!p.session) await p.connect();
      return p as unknown as EIP1193Provider;
    })
    .catch((e) => { reown = null; throw e; });
  return reown;
}

/** Wallets the owner can connect here: browser wallets (MetaMask, Rabby, Coinbase Wallet, …) and WalletConnect. */
export function useWallets(): WalletOption[] {
  const [found, setFound] = useState<WalletOption[]>([]);
  const [projectId, setProjectId] = useState("");
  useEffect(() => {
    const onAnnounce = (e: Event) => {
      const { info, provider } = (e as Announce).detail;
      setFound((ws) => (ws.some((w) => w.id === info.rdns) ? ws : [...ws, { id: info.rdns, name: info.name, icon: info.icon, provider: async () => provider }]));
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    api<{ reown_project_id?: string }>("/api/config").then((c) => setProjectId(c.reown_project_id ?? "")).catch(() => {});
    return () => window.removeEventListener("eip6963:announceProvider", onAnnounce);
  }, []);
  const eth = typeof window === "undefined" ? undefined : legacy();
  const browser = found.length || !eth ? found : [{ id: "injected", name: "Browser wallet", provider: async () => eth }];
  return projectId ? [...browser, { id: "walletconnect", name: "WalletConnect", icon: WALLETCONNECT_ICON, provider: () => walletConnect(projectId) }] : browser;
}

async function toSepolia(eth: EIP1193Provider) {
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: SEPOLIA_HEX }] });
    return;
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw new Error("Switch your wallet to Sepolia and try again");
  }
  await eth.request({
    method: "wallet_addEthereumChain",
    params: [{ chainId: SEPOLIA_HEX, chainName: "Sepolia", nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [SEPOLIA_RPC], blockExplorerUrls: ["https://sepolia.etherscan.io"] }],
  });
}

/** Connects `wallet` (or the browser's only wallet) on Sepolia; later sends go through it. */
export async function connectInjected(wallet?: WalletOption): Promise<Hex> {
  const eth = wallet ? await wallet.provider() : legacy();
  if (!eth) throw new Error("No browser wallet found. Install MetaMask or use WalletConnect.");
  const [account] = (await eth.request({ method: "eth_requestAccounts" })) as Hex[];
  await toSepolia(eth);
  active = eth;
  return account;
}

function connected(): EIP1193Provider {
  const eth = active ?? legacy();
  if (!eth) throw new Error("Connect a wallet first");
  return eth;
}

/** Sends a transaction from the connected wallet on Sepolia and waits for it to succeed. */
export async function sendInjected(tx: Tx): Promise<Hex> {
  const hash = (await connected().request({ method: "eth_sendTransaction", params: [{ from: tx.from!, to: tx.to, data: tx.data }] })) as Hex;
  const r = await sepoliaClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

type Capabilities = Record<string, { atomic?: { status?: string }; atomicBatch?: { supported?: boolean } }>;

/** Whether the connected wallet can run several calls as one atomic transaction on Sepolia (EIP-5792). */
export async function canBatch(from: Hex): Promise<boolean> {
  try {
    const caps = (await connected().request({ method: "wallet_getCapabilities", params: [from, [SEPOLIA_HEX]] } as never)) as Capabilities;
    const c = caps?.[SEPOLIA_HEX] ?? caps?.[String(sepolia.id)];
    return c?.atomic?.status === "supported" || c?.atomic?.status === "ready" || !!c?.atomicBatch?.supported;
  } catch {
    return false;
  }
}

/** Sends `txs` from `from` as one atomic batch (EIP-5792) and waits for it to succeed. */
export async function sendBatch(from: Hex, txs: Tx[]): Promise<Hex> {
  const eth = connected();
  const calls = txs.map((t) => ({ to: t.to, data: t.data, value: "0x0" }));
  const sent = (await eth.request({ method: "wallet_sendCalls", params: [{ version: "2.0.0", chainId: SEPOLIA_HEX, from, atomicRequired: true, calls }] } as never)) as string | { id: string };
  const id = typeof sent === "string" ? sent : sent.id;
  for (let i = 0; i < 90; i++) {
    const s = (await eth.request({ method: "wallet_getCallsStatus", params: [id] } as never)) as { status: number | string; receipts?: { transactionHash: Hex; status: string }[] };
    const failed = s.status === 400 || s.status === 500 || s.status === "FAILED" || s.receipts?.some((r) => r.status !== "0x1" && r.status !== "success");
    if (failed) throw new Error(`Transaction reverted${s.receipts?.[0] ? `: ${s.receipts[0].transactionHash}` : ""}`);
    if ((s.status === 200 || s.status === "CONFIRMED") && s.receipts?.length) return s.receipts[0].transactionHash;
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("Timed out waiting for the transaction");
}
