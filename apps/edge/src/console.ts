// Agentflare console: one static page served by the edge on CONSOLE_HOST. Wallets via EIP-6963 discovery and Reown AppKit (WalletConnect).
import html from "./console.html";
const clean = (v = "") => v.replace(/[^A-Za-z0-9_-]/g, "");
export const consoleHtml = (reownProjectId = "", jawApiKey = "") =>
  html.replaceAll("__REOWN_PROJECT_ID__", clean(reownProjectId)).replaceAll("__JAW_API_KEY__", clean(jawApiKey));
