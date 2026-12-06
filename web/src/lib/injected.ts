"use client";
import { createPublicClient, http, type EIP1193Provider } from "viem";
import { sepolia } from "viem/chains";
import { api } from "./api";
import type { Hex, Tx } from "./types";

const SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const SEPOLIA_HEX = "0xaa36a7";
const sepoliaClient = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC) });

let active: EIP1193Provider | null = null;

function legacy(): EIP1193Provider | undefined {
  return (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
}

type AppKit = import("@reown/appkit").AppKit;
let appKit: Promise<AppKit> | null = null;

/** Reown AppKit on Sepolia, created on first use: one modal for browser wallets, mobile wallets and WalletConnect QR. */
function reown(): Promise<AppKit> {
  appKit ??= Promise.all([
    api<{ reown_project_id?: string }>("/api/config"),
    import("@reown/appkit"),
    import("@reown/appkit-adapter-ethers"),
    import("@reown/appkit/networks"),
  ]).then(([config, { createAppKit }, { EthersAdapter }, { sepolia: network }]) => {
    if (!config.reown_project_id) throw new Error("Wallet connections are not configured on this server");
    return createAppKit({
      adapters: [new EthersAdapter()],
      networks: [network],
      defaultNetwork: network,
      projectId: config.reown_project_id,
      metadata: { name: "Agentflare", description: "The network layer for agents", url: location.origin, icons: [`${location.origin}/logo.png`] },
      features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, send: false, history: false },
      themeMode: "light",
    });
  }).catch((e) => { appKit = null; throw e; });
  return appKit;
}

/** Opens Reown's wallet picker and resolves once a wallet is connected on Sepolia; later sends go through it. */
export async function connectOwnerWallet(): Promise<Hex> {
  const kit = await reown();
  if (kit.getIsConnectedState()) await kit.disconnect();
  const eth = await new Promise<EIP1193Provider>((resolve, reject) => {
    let done = false;
    const finish = (f: () => void) => { if (!done) { done = true; f(); } };
    kit.subscribeProviders((ps) => {
      const p = ps.eip155 as EIP1193Provider | undefined;
      if (p && kit.getAddress()) finish(() => { kit.close(); resolve(p); });
    });
    kit.subscribeState((st) => {
      if (!st.open) setTimeout(() => finish(() => reject(new Error("No wallet connected"))), 1500);
    });
    kit.open({ view: "Connect" });
  });
  const [account] = (await eth.request({ method: "eth_requestAccounts" })) as Hex[];
  await toSepolia(eth);
  active = eth;
  return account;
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

/** Connects the browser's `window.ethereum` wallet on Sepolia; later sends go through it. */
export async function connectInjected(): Promise<Hex> {
  const eth = legacy();
  if (!eth) throw new Error("No browser wallet found. Install MetaMask or open this page in a wallet browser.");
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
export async function sendInjected(tx: Tx, onSent?: (hash: Hex) => void): Promise<Hex> {
  const hash = (await connected().request({ method: "eth_sendTransaction", params: [{ from: tx.from!, to: tx.to, data: tx.data }] })) as Hex;
  onSent?.(hash);
  const r = await sepoliaClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
  return hash;
}

type Capabilities = Record<string, { atomic?: { status?: string }; atomicBatch?: { supported?: boolean } }>;

/**
 * Whether the connected wallet can run several calls as one atomic transaction on Sepolia (EIP-5792): false only when
 * it says so. Wallets that cannot answer get a batch attempt, and `sendBatch` reports if they turn out not to support it.
 */
export async function canBatch(from: Hex): Promise<boolean> {
  try {
    const caps = (await connected().request({ method: "wallet_getCapabilities", params: [from, [SEPOLIA_HEX]] } as never)) as Capabilities;
    const c = caps?.[SEPOLIA_HEX] ?? caps?.[String(sepolia.id)];
    console.info("wallet_getCapabilities", from, caps);
    if (c?.atomic?.status === "unsupported") return false;
    return true;
  } catch {
    return true;
  }
}

/** Thrown by `sendBatch` when the wallet has no EIP-5792 atomic batching, so the caller can send calls one by one. */
export class BatchUnsupported extends Error {}
// EIP-1193 unsupported method / method not found, EIP-5792 unsupported capability / chain / atomicity.
const NO_BATCH_CODES = new Set([4200, -32601, 5700, 5710, 5760]);

/** Sends `txs` from `from` as one atomic batch (EIP-5792) and waits for it to succeed. */
export async function sendBatch(from: Hex, txs: Tx[], onSent?: () => void): Promise<Hex> {
  const eth = connected();
  const calls = txs.map((t) => ({ to: t.to, data: t.data, value: "0x0" }));
  let sent: string | { id: string };
  try {
    sent = (await eth.request({ method: "wallet_sendCalls", params: [{ version: "2.0.0", chainId: SEPOLIA_HEX, from, atomicRequired: true, calls }] } as never)) as string | { id: string };
  } catch (e) {
    const err = e as { code?: number; message?: string };
    if (NO_BATCH_CODES.has(err.code ?? 0) || /not supported|unsupported|does not exist|not found/i.test(err.message ?? "")) throw new BatchUnsupported(err.message);
    throw e;
  }
  const id = typeof sent === "string" ? sent : sent.id;
  onSent?.();
  for (let i = 0; i < 90; i++) {
    const s = (await eth.request({ method: "wallet_getCallsStatus", params: [id] } as never)) as { status: number | string; receipts?: { transactionHash: Hex; status: string }[] };
    const failed = s.status === 400 || s.status === 500 || s.status === "FAILED" || s.receipts?.some((r) => r.status !== "0x1" && r.status !== "success");
    if (failed) throw new Error(`Transaction reverted${s.receipts?.[0] ? `: ${s.receipts[0].transactionHash}` : ""}`);
    if ((s.status === 200 || s.status === "CONFIRMED") && s.receipts?.length) return s.receipts[0].transactionHash;
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("Timed out waiting for the transaction");
}
