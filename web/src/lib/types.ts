export type Hex = `0x${string}`;

export interface LogRow { ts: number; agent_name?: string; connection_name: string | null; kind: string; tool: string | null; verdict: "ok" | "refused"; reason: string | null }
export interface MailRow { id: string; agent_name?: string; direction: "in" | "out"; from_addr: string; from_name: string | null; to_addr: string; subject: string | null; snippet?: string; otp_code: string | null; read_at: number | null; received_at: number }
export interface Message extends MailRow { text: string | null; html: string | null; links: string[]; otp: { code: string; confidence: number } | null }
/** An app's own session key on Sepolia: its daily caps and what it has spent today. */
export interface AppSpend {
  chain: string; account: string; session_key: string; period: string; calls: number; gas_balance_eth: string; expires_at: number;
  spends: { token: "ETH" | "USDC"; allowance: string; spent_today: string; remaining: string }[];
}
export interface Connection { connection_name: string; agent_name?: string; mine?: boolean; app: string; consent_tx?: string | null; confirmed: number; created_at: number; scopes: string[]; status: string; spend?: AppSpend | null }
export interface Named { name: string; requests: number; refused: number }
/** `shared`: Agentflare's own parent, listed for every account with every agent's totals (`all_agents`, `all_requests`). */
export interface ZoneSummary extends Named { added_at: number; agents: number; imported: boolean; names: Named[]; shared?: boolean; all_agents?: number; all_requests?: number }
export interface ZoneAgent { name: string; mine: boolean; live: boolean; connections: number; unread: number; email: string; mcp_url: string; hostname: string; resolver: string }
export interface Zone {
  name: string; added_at: number; owner: string | null; owned: boolean; readonly: boolean; role: string; subregistry: string | null; expiry: number;
  universal_resolver: string; edge_domain: string; mail_domain: string;
  agents: ZoneAgent[]; connections: Connection[]; logs: LogRow[]; hourly: { h: number; ok: number; refused: number }[];
  tools: { kind: string; tool: string; ok: number; refused: number }[]; mail: MailRow[];
}
export interface Lease { managed: boolean; registrar: string; expiry: number; maxLease: number; guardians: string[] }
export interface Payment { ts: string; to_input: string | null; to_addr: string; amount_eth: string; memo: string | null; connection_name: string | null; tx_hash: string | null; status: string }
export interface Wallet {
  configured: boolean; account?: string; permission_id?: string; chain?: string; allowance_eth?: string; period?: string;
  spent_this_period_eth?: string; remaining_eth?: string; account_balance_eth?: string; gas_balance_eth?: string;
  permission_expires_at?: string; payments?: Payment[]; agent_key?: string;
}
export interface VerifiedAccount { chainId: number; account: string; expiresAt: number | null; verified: boolean; reason?: string }
export interface Agent {
  name: string; owner: string; resolver: string; agent_key: Hex; mcp_url: string; email: string; live: boolean;
  records: Record<string, string>; connections: Connection[]; logs: LogRow[]; unread: number;
  accounts: VerifiedAccount[]; lease: Lease | null; wallet: Wallet | null; jaw_api_key: string;
  erc8004: Erc8004 | null; registration_uri: string;
}
/** The agent's entry in the ERC-8004 IdentityRegistry and whether its ENSIP-25 record links back to it. */
export interface Erc8004 { id: string; registry: string; linked: boolean }
export interface AgentSummary { name: string; live: boolean; connections: number; unread: number; email: string; mcp_url: string }
export interface Tx { to: Hex; data: Hex; from?: Hex; label?: string }
export interface Inspect { name: string; owner: string; owned: boolean; operator: boolean; subregistry: string | null; expiry: number; can_delegate: boolean; imported: boolean }
