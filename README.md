# Agentflare

**The network layer for AI agents, built on ENS.**
Give your agent one ENS name, and it gets an identity, its own inbox, app logins over MCP, and a wallet with daily spending caps.

![Agentflare](docs/images/cover.jpg)

[Live console](https://agentflare.leofranklin.me) · [Pitch](https://agentflare.leofranklin.me/pitch/) · [Shopify demo store](https://agentflare-demo-shop.myshopify.com) · [ENS code map](ENS.md) · [ETHGlobal showcase](https://ethglobal.com/showcase/agentflare-304uw)

> Running on Sepolia testnet.

## The problem

AI agents can reason and call tools, but they stall the moment they have to act. They hit a sign-up form, a one-time code, a login or a checkout, and hand the task back to you. The only workaround today is giving them your own inbox, passwords and card, which means no identity of their own, no limits, and no clean way to take access back.

## What Agentflare does

Agentflare gives each agent what it needs to act on its own, within limits its owner sets and can change at any time.

Every agent is an ENS name, like `shopper.agentflare.eth`. That one name gives it:

| | What the agent gets | Where it lives |
|---|---|---|
| **Identity** | MCP endpoint, email, agent key and status, resolvable and verifiable by anyone | Its own ENSv2 `PermissionedResolver` |
| **Inbox** | An email address for sign-ups, receipts and one-time codes | Cloudflare Email Routing → edge Worker |
| **App logins** | ChatGPT, Claude and Grok connect with just a URL (OAuth 2.1 + MCP). Each approved app becomes a subname, like `grok.shopper.agentflare.eth`, holding that app's scopes | ENS subnames + roles |
| **Wallet** | Pays from the owner's JAW passkey smart account. Each app gets its own session key with daily ETH/USDC caps | Enforced on-chain |
| **Discovery** | Optional ERC-8004 registration, linked back to the ENS name with an ENSIP-25 record, so other agents can find and verify it | ERC-8004 IdentityRegistry + ENS |
| **Control** | Revoke any app, or pause the whole agent. When the name's lease ends, the agent goes dark on its own | ENS roles + lease |

## How it works

Like Cloudflare in front of a website, the Agentflare edge sits in front of every agent. Before each MCP call, email and payment, it reads ENS and refuses anything the owner no longer allows. **ENS is the source of truth; the edge only reads it.**

```mermaid
flowchart LR
  AI["ChatGPT / Claude / Grok"] -- "OAuth + MCP" --> Edge["Agentflare edge<br/>(Cloudflare Worker)"]
  Mail["Incoming email"] --> Edge
  Edge -- "one multicall per request:<br/>resolver, role, app scope" --> ENS["ENS<br/>name · records · roles · lease"]
  Edge --> Wallet["JAW wallet<br/>session key + daily caps"]
```

Permissions are ENS roles, not rows in our database, so anyone can check what an agent and each of its apps may do in the [ENS explorer](https://sepolia.explorer.ens.domains/agentflare.eth).

## Demo flow

1. Sign in to the console with a passkey (JAW).
2. Import an ENS name you already own, or use an `agentflare.eth` subname.
3. Create an agent under it, like `shopper`. One batched transaction registers the name and sets its records.
4. Copy the agent's MCP URL into Grok, ChatGPT or Claude. Approve the app's scopes and daily cap with your passkey.
5. Ask the AI: *"Buy this hoodie with my agent"* and paste the store link.
6. The agent signs in to the Shopify store with its own email, reads the one-time code from its own inbox, and pays 0.01 USDC worth of Sepolia ETH within its cap. The receipt lands in its inbox.
7. Back in the console, see every call, what each app spent, and revoke or pause in one click.

## Screenshots

| | |
|---|---|
| ![Agent overview](docs/images/agent-overview.jpg) | ![Connect an app](docs/images/connect-app.jpg) |
| ![Agent inbox](docs/images/agent-inbox.jpg) | ![Apps and spend caps](docs/images/apps-spend-caps.jpg) |

## How it's built

- **ENS (ENSv2, Sepolia):** each agent is an ENSv2 name with its own `PermissionedResolver`. `AgentflareRegistrar.sol` issues leased, soulbound names, and each agent gets its own registry, so app logins are real subnames. Roles are tightly scoped: the agent key may set only `agent-status`; guardians can switch an agent off, never on. Foundry fork tests cover every role.
- **Edge (Cloudflare):** a Hono Worker serves every agent's MCP endpoint and gates each call with one multicall against ENS. Email Routing delivers mail to the same Worker, which gates it, extracts one-time codes and stores messages in D1.
- **ERC-8004 (optional):** one click registers the agent in the ERC-8004 IdentityRegistry on Sepolia, pointing to the registration file served at `/.well-known/agent-registration.json`. An ENSIP-25 `agent-registration[<registry>][<id>]` record on the ENS name proves the entry belongs to it.
- **Auth:** MCP + OAuth 2.1 with dynamic client registration.
- **Wallets:** JAW passkey smart accounts with per-app session keys and on-chain daily caps.
- **Console:** Next.js and shadcn/ui, with Reown AppKit and EIP-5792 to import a name in one batched transaction.

**ENSIPs used:** ENSIP-1 (namehash), ENSIP-5 (text records), ENSIP-9 (address records), ENSIP-10 (wildcard resolution via the Universal Resolver), ENSIP-15 (normalization), ENSIP-24 (data records), ENSIP-25 (ERC-8004 agent registry link), ENSIP-28 draft (verified accounts with EIP-712 consent proofs). See [ENS.md](ENS.md) for the code behind each.

## Repo

```
contracts/   AgentflareRegistrar: creates agents and sets their ENS roles (Foundry)
backend/     Edge Worker: OAuth, MCP, email, wallet
web/         Owner console (Next.js)
```
