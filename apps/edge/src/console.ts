// Agentflare console: one static page served by the edge on CONSOLE_HOST. Wallets via EIP-6963 discovery and Reown AppKit (WalletConnect).
import html from "./console.html";
export const consoleHtml = (reownProjectId = "") => html.replaceAll("__REOWN_PROJECT_ID__", reownProjectId.replace(/[^A-Za-z0-9]/g, ""));
