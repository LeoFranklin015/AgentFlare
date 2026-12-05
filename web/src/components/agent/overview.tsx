"use client";
import { Users } from "lucide-react";
import { useState } from "react";
import { Empty, KeyValues, Verdict } from "@/components/shared/bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAddress } from "@/lib/format";
import { useOwnerTx } from "@/lib/owner-tx";
import type { Agent } from "@/lib/types";

type Props = { agent: Agent; onChange: () => void };

function useAction({ agent, onChange }: Props) {
  const { action } = useOwnerTx();
  const [busy, setBusy] = useState(false);
  const run = async (act: string, extra: Record<string, unknown>, done: string) => {
    setBusy(true);
    if (await action(agent.name, act, extra, done)) onChange();
    setBusy(false);
  };
  return { busy, run };
}

function KillSwitch(p: Props) {
  const { busy, run } = useAction(p), live = p.agent.live;
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-6">
        <div>
          <h3 className="font-medium">Agent switch</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {live
              ? "On: apps can call tools and mail is accepted. Turning off revokes the agent key's agent-status role on-chain; every app is refused and inbound mail bounces with 550."
              : "Off: every app is refused and inbound mail bounces with 550. Turning on re-grants the role."}
          </p>
        </div>
        <Switch aria-label="Agent switch" checked={live} disabled={busy} onCheckedChange={() => run(live ? "revoke_agent" : "restore_agent", {}, live ? "Agent turned off" : "Agent turned on")} />
      </CardContent>
    </Card>
  );
}

function Records({ agent: a }: Props) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Records</CardTitle><CardDescription>Read live from ENS.</CardDescription></CardHeader>
      <CardContent>
        <KeyValues rows={[
          ["MCP endpoint", a.mcp_url, a.mcp_url], ["Email", a.email, a.email],
          ["agent-status", `${a.records["agent-status"] || "—"}${a.live ? "" : " (record only; agent key role revoked, so the agent is Off)"}`],
          ["agent-context", a.records["agent-context"]], ["agent-endpoint[mcp]", a.records["agent-endpoint[mcp]"]], ["email record", a.records.email],
          ["agentflare-wallet", a.records["agentflare-wallet"]], ["Agent key", a.agent_key, a.agent_key], ["Resolver", a.resolver, a.resolver], ["Owner", a.owner],
        ]} />
      </CardContent>
    </Card>
  );
}

function LeaseCard(p: Props) {
  const { busy, run } = useAction(p), l = p.agent.lease;
  const [guardian, setGuardian] = useState("");
  if (!l) return null;
  const left = l.expiry - Date.now() / 1000, days = Math.floor(left / 86400);
  return (
    <Card className="pb-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-base">Lease and guardians</CardTitle>
          <CardDescription className="mt-1">Managed by AgentflareRegistrar <span className="font-mono">{l.registrar}</span>. The name is soulbound. When the lease lapses the name stops resolving and every call is refused. Guardians can switch the agent off, never on.</CardDescription>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => run("renew", { days: 30 }, "Lease renewed")}>Renew +30 days</Button>
      </CardHeader>
      <CardContent className="px-0">
        <div className="px-6 pb-4">
          <KeyValues rows={[
            ["Expires", <span key="e">{new Date(l.expiry * 1000).toLocaleString()} <Verdict ok={left > 0 && days >= 7}>{left > 0 ? `${days}d left` : "Expired"}</Verdict></span>],
            ["Max lease", `${Math.floor(l.maxLease / 86400)} days`],
          ]} />
        </div>
        {l.guardians.length ? (
          <Table>
            <TableHeader><TableRow><TableHead className="pl-6">Guardian</TableHead><TableHead>Can</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {l.guardians.map((g) => (
                <TableRow key={g}>
                  <TableCell className="pl-6 font-mono text-xs">{g}</TableCell><TableCell>Switch off</TableCell>
                  <TableCell className="pr-6 text-right"><Button size="sm" variant="destructive" disabled={busy} onClick={() => run("set_guardian", { guardian: g, enabled: false }, "Guardian removed")}>Remove</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty icon={Users}>No guardians yet.</Empty>}
        <form className="flex gap-2 border-t px-6 py-4" onSubmit={(e) => { e.preventDefault(); run("set_guardian", { guardian: guardian.trim(), enabled: true }, "Guardian added").then(() => setGuardian("")); }}>
          <Input className="font-mono" placeholder="0x… guardian address (teammate, monitor bot)" value={guardian} onChange={(e) => setGuardian(e.target.value)} />
          <Button type="submit" disabled={busy || !isAddress(guardian.trim())}>Add guardian</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function AccountsCard(p: Props) {
  const { busy, run } = useAction(p), acc = p.agent.accounts ?? [];
  return (
    <Card className="pb-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-base">Verified accounts</CardTitle>
          <CardDescription className="mt-1">ENSIP-28 (Draft): accounts this name lists, each with an EIP-712 consent proof checked live.</CardDescription>
        </div>
        {acc.some((x) => x.verified) ? null : <Button disabled={busy} onClick={() => run("publish_accounts", {}, "Proof published")}>Publish agent-key proof</Button>}
      </CardHeader>
      <CardContent className="px-0">
        {acc.length ? (
          <Table>
            <TableHeader><TableRow><TableHead className="pl-6">Chain</TableHead><TableHead>Account</TableHead><TableHead>Role</TableHead><TableHead>Proof expires</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {acc.map((x) => (
                <TableRow key={`${x.chainId}:${x.account}`}>
                  <TableCell className="pl-6">{x.chainId === 11155111 ? "Sepolia" : x.chainId}</TableCell>
                  <TableCell className="font-mono text-xs">{x.account}</TableCell>
                  <TableCell>{x.account.toLowerCase() === p.agent.agent_key.toLowerCase() ? "Agent key" : "—"}</TableCell>
                  <TableCell>{x.expiresAt ? new Date(x.expiresAt * 1000).toLocaleDateString() : "—"}</TableCell>
                  <TableCell><Verdict ok={x.verified}>{x.verified ? "Verified" : x.reason || "Unverified"}</Verdict></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty>No accounts listed yet.</Empty>}
      </CardContent>
    </Card>
  );
}

export function AgentOverview(p: Props) {
  return <div className="grid gap-6"><KillSwitch {...p} /><Records {...p} /><LeaseCard {...p} /><AccountsCard {...p} /></div>;
}
