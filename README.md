# Agentflare

**ENS-native identity, inboxes and kill switches for AI agents, enforced at the edge.**

Agentflare sits in front of an AI agent the way Cloudflare sits in front of a domain. ENSv2 holds the agent's identity, endpoint, permissions, accounts and liveness. The Agentflare edge (a Cloudflare Worker) reads ENS before every MCP call and every inbound email, and refuses anything ENS no longer allows, from the next block.

- Console: https://agentflare.leofranklin.me
- Agent MCP endpoint: `https://<label>--<parent>.leofranklin.me/mcp` (e.g. `https://research--agentflare.leofranklin.me/mcp`)
- Agent inbox: `<label>.<parent>@agents.leofranklin.me`
- Demo shop: https://shop.leofranklin.me (MCP at `/mcp`, ENS name `hoodiehut.eth`)
- Network: Sepolia, the ENSv2 deployment the ENS app and [explorer](https://sepolia.explorer.ens.domains/agentflare.eth) use (`ensdomains/contracts-v2` branch `post-audit-2`, `contracts/deployments/sepolia`)
- Registrar: `AgentflareRegistrar` at [`0x73fA32C697617C665D04C04e23236E8fD897736C`](https://sepolia.etherscan.io/address/0x73fA32C697617C665D04C04e23236E8fD897736C)

## What it does

1. **Create an agent from an ENSv2 name.** One transaction to `AgentflareRegistrar` creates `<label>.agentflare.eth`: a fresh `PermissionedResolver`, its records, an ENSIP-28 proof for the agent key, a soulbound subname with a lease, the agent's own app registry, and the agent key's liveness role.
2. **Connect any MCP client** (Claude, ChatGPT, MCP Inspector) with OAuth 2.1: discovery, dynamic client registration, PKCE, refresh tokens. The owner's consent registers the app as a real subname in the agent's registry (`claude.research.agentflare.eth`) and writes the app's scopes on it.
3. **Give it an inbox.** Cloudflare Email Routing delivers to the Worker; Resend sends. MCP tools read mail, wait for one-time codes and send mail to an address or an ENS name. Mail bodies are returned as untrusted external content.
4. **Revoke one app** by clearing that connection's `agentflare-scopes` record. Its next call gets `app_revoked`; other apps keep working.
5. **Revoke the whole agent** by removing the agent key's role on the `agent-status` record (owner, or a guardian). Every app gets `agent_revoked` and inbound mail is rejected with SMTP 550.
6. **Give it a wallet (JAW).** The owner signs in to a [JAW](https://jaw.id) passkey smart account and grants the agent key (the key listed in ENS) a capped native-ETH allowance on JAW's Permissions Manager. Payments run on Base Sepolia, where JAW's bundler is reliable; JAW's Sepolia bundler rejected userOps with `AA26` during the build (the same account worked through Pimlico's public bundler). Identity, consent and the kill switch stay in ENS on Sepolia, and the edge checks them before every payment. `wallet_send` pays an address or ENS name from the owner's account; the allowance, period and expiry are enforced on-chain, and the edge refuses every payment when the agent is off, its lease lapsed, or the app lacks `wallet:spend` in ENS. The owner can revoke the JAW permission at any time. The JAW account can be published in the agent's `agentflare-wallet` record.
7. **Let it lapse.** If the owner stops renewing the lease, the name expires, stops resolving, and the edge refuses it with no server action.

## Architecture

```
MCP client ──OAuth/MCP──▶ agentflare-edge (Cloudflare Worker) ──reads──▶ ENSv2 on Sepolia
mail sender ──SMTP──▶ Cloudflare Email Routing ─▶ same Worker            (UniversalResolverV2,
                                                  │                        PermissionedResolver,
                                                  ├─ D1: tokens, logs,     UserRegistry,
                                                  │   mail, encrypted keys AgentflareRegistrar)
                                                  └─ Resend: outbound mail
```

- **On-chain (ENS):** names, resolver, records, roles, lease, guardians, ENSIP-28 proofs, per-app scopes.
- **Off-chain (D1):** OAuth tokens, mail, logs, the agent private key (AES-GCM encrypted). The agent key never pays gas.
- **Gate:** per request, one multicall reads the resolver from `UniversalResolverV2`, the agent key's role on `agent-status`, and the connection's scopes. Results are cached per block number, so revocation applies from the next block.

### Repo layout

| Path | What |
|---|---|
| `backend/` | Edge Worker (Hono on Cloudflare Workers): `routes/` (console API, agent host: OAuth, MCP, consent), `services/`, `ens/` (ENSv2 reads/writes, ENSIP-28, generated ABIs), `mail/`, `db/`, wallet and gate |
| `backend/shop/` | Hoodie Hut demo shop Worker: email-OTP signup and orders, web and MCP |
| `backend/scripts/` | Step-0 proof, deploys, end-to-end and live checks (`CONSOLE_URL` / `AGENT_URL` override the target) |
| `backend/test/` | Unit and route tests (name mapping, OTP extraction, resource hashing, ENSIP-28, host routing) |
| `web/` | Owner console and OAuth consent page: Next.js App Router, Tailwind, shadcn/ui, JAW SDK. Static export served by the Worker |
| `contracts/` | `AgentflareRegistrar` and `ENSProxyChecker` (Foundry), minimal ENSv2 interfaces, Sepolia fork tests |

## AgentflareRegistrar

ENSv2 separates the registry (ownership, expiry, roles) from resolvers (records), and lets a contract hold `ROLE_REGISTRAR` and `ROLE_RENEW` on a `UserRegistry` to enforce registration policy in code ([Exploring subnames in ENSv2](https://ens.domains/blog/post/exploring-subnames-ensv2)). `AgentflareRegistrar` is that policy for agents. It uses only stock ENSv2 contracts underneath (`UserRegistry`, `PermissionedResolver`, `VerifiableFactory`) and official EAC role bits.

| Mechanic | How |
|---|---|
| One-transaction creation | `createAgent` deploys a `PermissionedResolver` through `VerifiableFactory`, initializes records and ENSIP-28 data, grants the agent key `ROLE_SET_TEXT` on `agent-status` only, hands resolver roles to the owner, drops its own, and registers the subname |
| Verified agent key | The agent key's ENSIP-28 EIP-712 consent signature is checked on-chain before anything is written |
| Soulbound names | Subnames are registered with an empty role bitmap: no transfer, resolver or subregistry roles, so the identity cannot be sold or repointed |
| Lease as a dead-man's switch | Expiry is the `UserRegistry` expiry, capped at a deploy-time maximum. Only the owner can renew, through the registrar. An expired name stops resolving |
| Guardian brake | The owner appoints guardians who can `switchOff` (revoke the agent key's role) but cannot `switchOn`, renew or take the name |
| No hard-coded values | Parent registry, factory, resolver implementation, parent name, max lease and per-owner cap are constructor parameters. The deploy script reads ENS addresses from the deployment file and the parent's registry on-chain |

Fork tests run against the live Sepolia ENSv2 contracts and the real `agentflare.eth` registry:

```sh
cd contracts
forge install foundry-rs/forge-std --no-git
SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com \
PARENT_REGISTRY=0x4bc6e60Eb135bE8A29009c7990136916fd3cc931 PARENT_OWNER=0xE08224B2CfaF4f27E2DC7cB3f6B99AcC68Cf06c0 \
FACTORY=0xDa70306C98E97eCe36F997a21368e53298572991 RESOLVER_IMPL=0x115eb53F0c60696633855F90b138178Fb40b2b2C \
REGISTRY_IMPL=0x0822d199699f0a9D378617817a1439663234a126 forge test
```

## ENS records and roles

| Name | Record / role | Meaning |
|---|---|---|
| `research.agentflare.eth` | `agent-status` text, plus `ROLE_SET_TEXT` on it for the agent key | Liveness. Removing the role is the kill switch |
| | `agent-context`, `agent-endpoint[mcp]`, `email`, `addr` | Description, MCP URL, inbox, agent key |
| | `accounts-chains`, `accounts[11155111]`, `accounts[11155111][<key>]` (data) | ENSIP-28 owned account with EIP-712 proof |
| `claude.research.agentflare.eth` (registered in the agent's registry, same resolver) | `agentflare-scopes`, `agentflare-app` | One app's consent and scopes. Empty scopes = app revoked |

| Where | Who | Role | Why |
|---|---|---|---|
| `agentflare.eth` registry | Current registrar | Registrar, Renew | Create agents and renew their leases |
| | Earlier registrars | Renew | Renew leases of agents they created |
| `<agent>.<parent>` (agentflare.eth or an imported name) | Owner | Unregister | Delete the agent for good. No Set Resolver, Transfer or Renew, so the lease and guardians cannot be bypassed |
| Agent's registry | Owner | Registrar, Renew, Unregister (and admin) | Connect, renew and disconnect app subnames. The registrar keeps nothing here |
| Agent's resolver | Owner | Every record role (and admin) | Edit any record |
| | Agent key | Set Text on `agent-status` only | Its liveness switch |
| | Registrar | Set Text admin on `agent-status` only | Guardians switch the agent off; the owner switches it on |
| | `agentflare-wallet` text | The owner's JAW smart account the agent spends from (optional, set from the console) |
| `hoodiehut.eth` | records + ENSIP-28 proof | Lets the agent verify the shop with `identity_verify` |
| Imported `example.eth` (its subregistry) | root `ROLE_REGISTRAR` + `ROLE_RENEW`, no admin roles | Optional operator (e.g. the owner's JAW account) that can create and renew agent subnames; the owner keeps the name and can revoke |

## ENSIPs and standards

- **ENSv2** registries, `PermissionedResolver`, EAC roles, `UniversalResolverV2`.
- **ENSIP-28 (Draft)** owned accounts: written at creation, verified on-chain by the registrar and live by `identity_verify`.
- **ENSIP-10 / ENSIP-1** resolution and namehash; DNS-encoded names.
- **JAW** smart accounts and permissions (`JustaPermissionManager` `executeBatchWithPermission`): the agent key is the permission's spender and calls it directly, so payments do not depend on a bundler.
- **MCP** streamable HTTP; **OAuth 2.1** with RFC 8414/9728 discovery, RFC 7591 registration and PKCE.

## MCP tools

| Server | Tools |
|---|---|
| Agent (`/mcp` on the agent host) | `identity_whoami`, `identity_verify`, `inbox_list`, `inbox_read`, `inbox_wait_for_otp`, `inbox_send`, `wallet_status`, `wallet_send` |
| Demo shop (`shop.leofranklin.me/mcp`) | `shop_catalog`, `shop_signup`, `shop_verify`, `shop_order` |

Scopes: `identity:read`, `inbox:read`, `inbox:send`, `wallet:read`, `wallet:spend`.

Every agent host also serves a public agent card at `/.well-known/agent-card.json`, read live from its ENS records: description (`agent-context`), MCP endpoint, email, wallet, liveness and ENSIP-28 accounts with their verification result.

## Run it

Requirements: Node 22, Foundry, a Cloudflare account (Free works), a Resend key for the mail domain, a Sepolia key with test ETH.

```sh
npm install && npm --prefix web install
npm test                                         # backend unit and route tests
npm run typecheck                                # backend + scripts
npm run build:web                                # Next.js static export to web/out
ENSV2_DEPLOYMENTS=<contracts-v2>/contracts/deployments/sepolia npx tsx backend/scripts/gen-deployments.ts   # ENSv2 Sepolia ABIs/addresses
PARENT=agentflare.eth npx tsx backend/scripts/parent-registry.ts  # parent's UserRegistry (setParent + setSubregistry)
SEPOLIA_TEST_PRIVATE_KEY=... npx tsx backend/scripts/step0.ts            # register a parent, prove revoke
SEPOLIA_TEST_PRIVATE_KEY=... npx tsx backend/scripts/deploy-registrar.ts # deploy + grant registrar roles
npm run deploy                                   # builds web/, deploys the edge Worker with it (secrets via `wrangler secret put`)
cd backend/shop && npx wrangler deploy           # shop
```

Edge configuration is in `backend/wrangler.jsonc` (domains, mail domain, RPC, optional `UNIVERSAL_RESOLVER` override). Secrets (`RESEND_API_KEY`, `AGENT_KEY_ENC_KEY`, `TOKEN_PEPPER`, `JAW_API_KEY`, `SPONSOR_KEY`, `PIMLICO_API_KEY`) are Worker secrets and never committed.

## Cuts and notes

| Cut | Why / replacement |
|---|---|
| Gas for agent payments | The agent key pays a small amount of Base Sepolia ETH gas per payment (topped up from the owner's JAW account when granting). Next step: a JAW-compatible paymaster |
| JAW CLI MCP (`jaw mcp`) | Runs on the owner's machine and opens keys.jaw.id for every account call, so it cannot run inside the edge. It is the owner-side companion; agents pay through Agentflare's `wallet_send` |
| Chain watcher, Durable Object cache | Not needed: ENS is read on every call, cached per block |
| Live-streamed logs | Plain table from D1 with refused calls highlighted |
| ChatGPT in the demo | Works with the same OAuth/MCP surface, but custom MCP servers need a Business/Enterprise workspace; MCP Inspector is the second app |
| Signed outbound headers, shop signature check | Next step |
| R2 raw MIME storage | Parsed text is stored in D1 only |


## Next steps

ENSIP-31 payment preference, ENSIP-25 / ERC-8004 link, `profile_set_status`, USDC and x402 payments through the same permission, receipt parsing, fleet view, mainnet and offchain names, custom mail domains, signed mail and ERC-1271 agent keys in the registrar.
