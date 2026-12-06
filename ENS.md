# ENS in Agentflare

ENS is Agentflare's permission system. Each agent is an ENSv2 name with its own PermissionedResolver. Each app connected to it is a real subname in the agent's own registry. Every request the agent receives is checked against ENS first.

This file links the code that does each part.

## Live on Sepolia

| Contract | Address |
|---|---|
| `AgentflareRegistrar` (issues names under agentflare.eth) | [`0xCd86B1bB04f8fE8034Ff95f945D5aBE60AF63040`](https://sepolia.etherscan.io/address/0xCd86B1bB04f8fE8034Ff95f945D5aBE60AF63040) |
| agentflare.eth registry | [`0x4bc6e60Eb135bE8A29009c7990136916fd3cc931`](https://sepolia.etherscan.io/address/0x4bc6e60Eb135bE8A29009c7990136916fd3cc931) |

The registrar only uses stock ENSv2 contracts: `VerifiableFactory`, `PermissionedResolver` and `UserRegistry`.

## 1. Creating an agent: [`contracts/src/AgentflareRegistrar.sol`](contracts/src/AgentflareRegistrar.sol)

| What | Code |
|---|---|
| Role bits used for each party | [constants](contracts/src/AgentflareRegistrar.sol#L30-L39) |
| One transaction creates the agent: resolver, records, ENSIP-28 proof, name, app registry, switch-on | [`_create`](contracts/src/AgentflareRegistrar.sol#L151) |
| Resolver: the owner gets every record role, and the registrar keeps only Set Text admin | [`_deployResolver`](contracts/src/AgentflareRegistrar.sol#L173) |
| App registry: the owner gets Registrar, Renew and Unregister, and the registrar drops its temporary link role | [`_deployAppRegistry`](contracts/src/AgentflareRegistrar.sol#L189) |
| Lease is the ENS expiry: only the owner renews, never beyond the maximum lease | [`_renew`](contracts/src/AgentflareRegistrar.sol#L207) |
| Guardians are appointed by the owner | [`setGuardian`](contracts/src/AgentflareRegistrar.sol#L218) |
| Switch off (owner or guardian) and switch on (owner only) | [`switchOff`](contracts/src/AgentflareRegistrar.sol#L228), [`switchOn`](contracts/src/AgentflareRegistrar.sol#L241) |
| Gasless owner actions with EIP-712 signatures, so a relayer gains no authority | [`...BySig`](contracts/src/AgentflareRegistrar.sol#L256) |
| The `agent-status` record that the agent key may change | [`STATUS_RESOURCE`](contracts/src/AgentflareRegistrar.sol#L357) |

## 2. Who can do what

| Party | ENSv2 roles | Why it's useful |
|---|---|---|
| Owner, on the agent name | Unregister only | The agent is soulbound: it can be deleted but not transferred, sold or repointed. |
| Owner, on the resolver | Every record role, with admin | The owner controls the agent's endpoint, email and records. |
| Owner, on the app registry | Registrar, Renew, Unregister, with admin | Only the owner connects or removes apps. |
| Agent key | Set Text on `agent-status` only | A leaked key can't change the email, endpoint or apps. Revoking this role switches the agent off everywhere. |
| Apps | None | Each app is a subname holding its scopes, visible in the ENS explorer and removable on its own. |
| Guardians | Can switch off, never on | A teammate or monitoring bot can stop a runaway agent but can't restart it. |
| Registrar | Set Text admin on the resolver | Its code only toggles `agent-status`. It drops every temporary role during creation, so it can't take over an agent or its apps. |

## 3. Agents under your own ENS name: [`backend/src/ens/create.ts`](backend/src/ens/create.ts)

Users can import an ENSv2 name they own and create agents under it, with the same roles as the registrar gives.

| What | Code |
|---|---|
| The same roles as the registrar | [role constants](backend/src/ens/create.ts#L9-L14) |
| Grant and revoke the agent key's `agent-status` role | [`grantStatusRole` / `revokeStatusRole`](backend/src/ens/create.ts#L18-L23) |
| The agent's own app registry | [`buildAppRegistryTxs`](backend/src/ens/create.ts#L40) |
| The full creation batch, sent in one wallet approval with EIP-5792 | [`buildCreateTxs`](backend/src/ens/create.ts#L55) |

## 4. Apps as real subnames: [`backend/src/ens/apps.ts`](backend/src/ens/apps.ts)

| What | Code |
|---|---|
| Find the agent's app registry | [`appRegistryOf`](backend/src/ens/apps.ts#L20) |
| Register an app like `grok.shopper.agentflare.eth` when the owner approves it | [`appRegisterCall`](backend/src/ens/apps.ts#L32) |
| Write the app's scopes as text records | [`encodeConnectionRecords`](backend/src/ens/index.ts#L90) |
| OAuth consent sends both in one owner transaction | [`backend/src/oauth.ts`](backend/src/oauth.ts#L74-L75) |

## 5. Enforcement at the edge: [`backend/src/ens/index.ts`](backend/src/ens/index.ts), [`backend/src/gate.ts`](backend/src/gate.ts)

| What | Code |
|---|---|
| One multicall reads the agent's resolver through the Universal Resolver, the agent key's `agent-status` role and the app's scopes | [`readGate`](backend/src/ens/index.ts#L33) |
| Allows or blocks a request from that read | [`gate`](backend/src/gate.ts#L20) |
| Runs before every MCP tool call, checking the app's scopes | [`backend/src/mcp.ts`](backend/src/mcp.ts#L116) |
| Runs before every incoming email | [`backend/src/mail/inbound.ts`](backend/src/mail/inbound.ts#L18) |
| Records and addresses of any name through the Universal Resolver | [`resolveTexts`](backend/src/ens/index.ts#L51), [`resolveAddr`](backend/src/ens/index.ts#L65) |

## 6. Verified agent key (ENSIP-28): [`backend/src/ens/accounts.ts`](backend/src/ens/accounts.ts)

| What | Code |
|---|---|
| EIP-712 consent types and domain | [`CONSENT_TYPES`](backend/src/ens/accounts.ts#L5-L11) |
| Data records listing the account with its proof (ENSIP-24) | [`accountSetters`](backend/src/ens/accounts.ts#L14) |
| Verify proofs live with ERC-1271 or ecrecover | [`verifyAccounts`](backend/src/ens/accounts.ts#L32) |

## 7. ERC-8004 registry link (ENSIP-25, optional): [`backend/src/ens/erc8004.ts`](backend/src/ens/erc8004.ts)

| What | Code |
|---|---|
| The ERC-8004 IdentityRegistry on Sepolia | [`IDENTITY_REGISTRY`](backend/src/ens/erc8004.ts#L5) |
| ENSIP-25 record key, with the registry as an ERC-7930 address | [`interopAddress` / `registrationKey`](backend/src/ens/erc8004.ts#L14-L22) |
| Register the agent, pointing to its registration file | [`registerCall`](backend/src/ens/erc8004.ts#L26) |
| Read the minted agent ID, only if the owner registered this agent | [`registeredId`](backend/src/ens/erc8004.ts#L29) |
| Owner actions: register, then write the ENSIP-25 record | [`erc8004_register` / `erc8004_link`](backend/src/routes/agents.ts#L191-L204) |
| Registration file served at `/.well-known/agent-registration.json`, built from the ENS records | [`agentRegistration`](backend/src/mcp.ts#L31) |
| "Register on ERC-8004" in the console | [`Erc8004Card`](web/src/components/agent/overview.tsx#L265) |

## 8. Tests: [`contracts/test/AgentflareRegistrar.t.sol`](contracts/test/AgentflareRegistrar.t.sol)

Foundry tests run against a fork of live Sepolia ENSv2:

- [`test_createAgent_oneTx`](contracts/test/AgentflareRegistrar.t.sol#L52): one transaction creates a working agent.
- [`test_rolesAreTight_andAppsAreSubnames`](contracts/test/AgentflareRegistrar.t.sol#L70): each party holds only its roles, and the agent key can't touch any other record.
- [`test_guardianBrakeOnly`](contracts/test/AgentflareRegistrar.t.sol#L112): guardians switch off, never on.
- [`test_leaseLapses_andRenewCapped`](contracts/test/AgentflareRegistrar.t.sol#L137): an expired agent stops resolving, and renewals are capped.
- [`test_rejectsBadConsent`](contracts/test/AgentflareRegistrar.t.sol#L155): an invalid ENSIP-28 proof is rejected.
- [`test_bySig_*`](contracts/test/AgentflareRegistrar.t.sol#L224): signed actions reject replays, wrong signers and tampered parameters.

## ENSIPs used

- ENSIP-1: namehash
- ENSIP-5: text records
- ENSIP-9: address records
- ENSIP-10: wildcard resolution through the Universal Resolver
- ENSIP-24: data records
- ENSIP-28 (draft): verified accounts

Labels are limited to lowercase `a-z`, `0-9` and `-`, a subset that ENSIP-15 normalization leaves unchanged.
