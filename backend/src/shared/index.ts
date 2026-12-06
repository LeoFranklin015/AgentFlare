export const SCOPES = ["identity:read", "inbox:read", "inbox:send", "wallet:read", "wallet:spend"] as const;
export type Scope = (typeof SCOPES)[number];
export type ToolError = "agent_revoked" | "app_revoked" | "missing_scope" | "connection_pending" | "not_found" | "timeout" | "upstream_error" | "rate_limited" | "wallet_not_set" | "spend_refused" | "checkout_failed";
