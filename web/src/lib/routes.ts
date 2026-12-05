export type ZoneSection = "overview" | "agents" | "email" | "apps" | "security" | "analytics" | "settings";
export type AgentTab = "overview" | "apps" | "inbox" | "wallet" | "events";

export const href = {
  home: () => "/",
  agents: () => "/agents/",
  zone: (name: string, s: ZoneSection = "overview") => `/zone/?name=${encodeURIComponent(name)}${s === "overview" ? "" : `&s=${s}`}`,
  create: (zone: string) => `/zone/new/?name=${encodeURIComponent(zone)}`,
  agent: (name: string, tab: AgentTab = "overview") => `/agent/?name=${encodeURIComponent(name)}${tab === "overview" ? "" : `&tab=${tab}`}`,
};
