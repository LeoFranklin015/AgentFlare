import { type Context, Hono } from "hono";
import { encodeFunctionData } from "viem";
import { contract } from "../ens/index";
import { registrarFor } from "../ens/registrar";
import { json, now } from "../env";
import { client } from "../gate";
import { hasRootRoles, listZones, nameAccess, OPERATOR_BITMAP, zoneView } from "../services/zones";
import { type AppEnv } from "../types";

const ctx = (c: Context<AppEnv>) => ({ req: c.req.raw, env: c.env, addr: c.get("addr") });

/** ENS names the signed-in owner imported or runs agents under. */
export const zoneRoutes = new Hono<AppEnv>()
  .get("/api/zones", async (c) => {
    const { env, addr } = ctx(c);
    return json({ address: addr, zones: await listZones(env, addr) });
  })
  .post("/api/zones/inspect", async (c) => {
    const { req, env, addr } = ctx(c);
    const ib = (await req.json().catch(() => ({}))) as any;
    const name = String(ib.name ?? "").toLowerCase().trim();
    if (!/^[a-z0-9-]+\.eth$/.test(name)) return json({ error: "Enter a second-level ENS name like example.eth" }, 400);
    // `as`: the owner wallet connected for delegation, when it is not the signed-in account.
    const who = /^0x[0-9a-fA-F]{40}$/.test(String(ib.as ?? "")) ? String(ib.as).toLowerCase() : addr;
    const a = await nameAccess(env, name, who), mine = who === addr ? a : await nameAccess(env, name, addr);
    if (!a.owner) return json({ error: `${name} is not registered in ENSv2 on Sepolia` }, 404);
    const pc = client(env);
    const expiry = Number(await pc.readContract({ ...contract("ETHRegistry"), functionName: "findExpiry", args: [name.split(".")[0]] } as any).catch(() => 0));
    const canDelegate = a.owned && !!a.sub && (await hasRootRoles(pc, a.sub, OPERATOR_BITMAP << 128n, who));
    const imported = !!(await env.DB.prepare("SELECT 1 FROM zones WHERE name = ? AND owner_address = ?").bind(name, addr).first());
    return json({ name, owner: a.owner, owned: a.owned, operator: mine.operator, subregistry: a.sub, expiry, can_delegate: canDelegate, imported });
  })
  .post("/api/zones/operator", async (c) => {
    const { req, env, addr } = ctx(c);
    const b = (await req.json().catch(() => ({}))) as any;
    // `owner`: the owner wallet signs the grant; the operator defaults to the signed-in (passkey) account.
    const owner = /^0x[0-9a-fA-F]{40}$/.test(String(b.owner ?? "")) ? String(b.owner).toLowerCase() : addr;
    const name = String(b.name ?? "").toLowerCase().trim(), operator = String(b.operator ?? (owner !== addr ? addr : ""));
    if (!/^0x[0-9a-fA-F]{40}$/.test(operator)) return json({ error: "Operator must be an Ethereum address" }, 400);
    if (operator.toLowerCase() === owner) return json({ error: "The operator must be a different account from the owner" }, 400);
    const a = await nameAccess(env, name, owner);
    if (!a.owned) return json({ error: `Only the owner of ${name} can change its operators` }, 403);
    if (!a.sub) return json({ error: `${name} has no subname registry, so there is nothing to delegate` }, 409);
    const fn = b.revoke ? "revokeRootRoles" : "grantRootRoles";
    return json({ tx: { from: owner, to: a.sub, data: encodeFunctionData({ abi: contract("UserRegistryImpl").abi, functionName: fn, args: [OPERATOR_BITMAP, operator] } as any) }, roles: OPERATOR_BITMAP.toString() });
  })
  .post("/api/zones", async (c) => {
    const { req, env, addr } = ctx(c);
    const b = (await req.json().catch(() => ({}))) as any;
    const name = String(b.name ?? "").toLowerCase().trim();
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(name)) return json({ error: "Enter an ENS name like example.eth" }, 400);
    const a = await nameAccess(env, name, addr);
    if (!a.owner) return json({ error: `${name} is not registered in ENSv2 on Sepolia` }, 404);
    if (!a.owned && !a.operator) return json({ error: `${name} is owned by ${a.owner}, and your wallet holds no operator roles on it` }, 403);
    const rows = [addr];
    if (b.operator && a.owned) {
      const op = String(b.operator).toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(op) || !a.sub || !(await hasRootRoles(client(env), a.sub, OPERATOR_BITMAP, op))) return json({ error: "The operator does not hold the roles on-chain yet" }, 409);
      rows.push(op);
    }
    for (const r of rows) await env.DB.prepare("INSERT OR IGNORE INTO zones (name, owner_address, added_at) VALUES (?,?,?)").bind(name, r, now()).run();
    return json({ name, role: a.owned ? "owner" : "operator" });
  })
  .delete("/api/zones/:zone{[a-z0-9.-]+\\.eth}", async (c) => {
    const { env, addr } = ctx(c);
    const zone = (await listZones(env, addr)).find((x) => x.name === c.req.param("zone"));
    if (!zone) return json({ error: "not_found" }, 404);
    if (zone.agents) return json({ error: "This name still has agents" }, 409);
    await env.DB.prepare("DELETE FROM zones WHERE name = ? AND owner_address = ?").bind(zone.name, addr).run();
    return json({ ok: true });
  })
  .get("/api/zones/:zone{[a-z0-9.-]+\\.eth}", async (c) => {
    const { env, addr } = ctx(c);
    const zone = (await listZones(env, addr)).find((x) => x.name === c.req.param("zone"));
    if (!zone) return json({ error: "not_found" }, 404);
    const reg = registrarFor(zone.name);
    return json({ ...(await zoneView(env, addr, zone)), registrar: reg ? { address: reg.address, max_lease_days: Math.floor(reg.maxLease / 86400), max_agents: reg.maxAgentsPerOwner } : null });
  });
