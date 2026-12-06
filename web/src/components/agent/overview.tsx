"use client";
import { Activity, ArrowUpRight, Inbox as InboxIcon, Plug, ShieldCheck, Users, Wallet as WalletIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CopyButton, Empty, Verdict } from "@/components/shared/bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, fullTime, isAddress, label, plural, short } from "@/lib/format";
import { useOwnerTx } from "@/lib/owner-tx";
import { href } from "@/lib/routes";
import type { Agent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AppLogo, Brand } from "./brand";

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

const DAY = 86_400;
const daysLeft = (expiry: number) => Math.max(0, Math.floor((expiry - Date.now() / 1000) / DAY));

function Meter({ value, tone = "primary" }: { value: number; tone?: "primary" | "brand" | "destructive" }) {
  const pct = Math.min(100, Math.max(0, value * 100));
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full", { primary: "bg-primary", brand: "bg-brand", destructive: "bg-destructive" }[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Metric({ title, value, children }: { title: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-4">
      <div className="text-xs text-muted-foreground">{title}</div>
      <div className="mt-0.5 truncate text-lg font-semibold tabular-nums">{value}</div>
      {children ? <div className="mt-1.5 text-xs text-muted-foreground">{children}</div> : null}
    </div>
  );
}

/** Live state with the on-chain switch, and the lease and traffic numbers that go with it. */
function StatusPanel(p: Props) {
  const { busy, run } = useAction(p), { live, lease, logs } = p.agent;
  const since = Date.now() / 1000 - DAY, today = logs.filter((l) => l.ts >= since);
  const blocked = today.filter((l) => l.verdict === "refused").length, last = logs[0];
  const left = lease ? daysLeft(lease.expiry) : 0;
  return (
    <Card className="gap-0 py-0">
      <div className={cn("flex items-center gap-4 px-5 py-4", live ? "bg-success-bg/60" : "bg-destructive-bg/70")}>
        <span className="relative flex size-3 shrink-0">
          {live ? <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-40 motion-reduce:hidden" /> : null}
          <span className={cn("relative inline-flex size-3 rounded-full", live ? "bg-success" : "bg-destructive")} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{live ? "Agent is live" : "Agent is off"}</div>
          <p className="text-sm text-muted-foreground">
            {live
              ? "Apps can call tools and mail is accepted. Switching off revokes the agent key's role on-chain: every app is refused and inbound mail bounces."
              : "Every app is refused and inbound mail bounces with 550. Switching on re-grants the agent key's role on-chain."}
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-2.5 text-sm font-medium">
          <span className={live ? "text-success" : "text-destructive"}>{live ? "On" : "Off"}</span>
          <Switch aria-label="Agent switch" checked={live} disabled={busy} onCheckedChange={() => run(live ? "revoke_agent" : "restore_agent", {}, live ? "Agent turned off" : "Agent turned on")} />
        </label>
      </div>
      <div className="grid divide-y border-t border-border-soft sm:grid-cols-3 sm:divide-x sm:divide-y-0 [&>*]:border-border-soft">
        <Metric title="Lease" value={lease ? `${left} days left` : "Not leased"}>
          {lease ? <><Meter value={left / (lease.maxLease / DAY)} tone={left < 7 ? "destructive" : "primary"} /><div className="mt-1.5">Ends {new Date(lease.expiry * 1000).toLocaleDateString()}</div></> : "The name does not expire."}
        </Metric>
        <Metric title="Calls in the last 24 hours" value={`${today.length}${today.length === logs.length && logs.length >= 50 ? "+" : ""}`}>
          {blocked ? <span className="text-destructive">{blocked} blocked</span> : "None blocked"}
        </Metric>
        <Metric title="Last activity" value={last ? <span title={fullTime(last.ts)}>{ago(last.ts)}</span> : "None yet"}>
          {last ? <span className="font-mono">{last.connection_name ? `${label(last.connection_name)} · ` : ""}{last.tool ?? last.kind}</span> : "Connect an app to get started."}
        </Metric>
      </div>
    </Card>
  );
}

function Capability({ to, icon, tile, title, value, detail, children }: { to: string; icon: ReactNode; tile?: string; title: string; value: ReactNode; detail: ReactNode; children?: ReactNode }) {
  return (
    <Link href={to} className="group flex min-w-0 flex-col rounded-lg border bg-card p-4 transition-colors hover:border-primary/50">
      <div className="flex items-center justify-between">
        <div className={cn("grid size-8 place-items-center rounded-md", tile ?? "bg-muted text-muted-foreground")}>{icon}</div>
        <ArrowUpRight className="size-4 text-faint transition-colors group-hover:text-primary" />
      </div>
      <div className="mt-3 text-[13px] text-muted-foreground">{title}</div>
      <div className="truncate text-base font-semibold">{value}</div>
      <div className="truncate text-xs text-muted-foreground">{detail}</div>
      {children ? <div className="mt-auto pt-3">{children}</div> : null}
    </Link>
  );
}

/** What the agent has: an ENS identity, an inbox, app logins and a capped wallet. */
function Capabilities({ agent: a }: Props) {
  const apps = a.connections.filter((c) => c.status === "active"), w = a.wallet;
  const verified = a.accounts?.some((x) => x.verified);
  const allowance = Number(w?.allowance_eth ?? 0), spent = Number(w?.spent_this_period_eth ?? 0);
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Capability to="#records" icon={<Brand src="ens" />} tile="bg-[#0080bc]" title="Identity" value={verified ? "Verified on ENS" : "Named on ENS"} detail={`Resolver ${short(a.resolver)}`}>
        <Verdict ok={verified}>{verified ? "Agent-key proof live" : "Proof not published"}</Verdict>
      </Capability>
      <Capability to={href.agent(a.name, "inbox")} icon={<InboxIcon className="size-4" />} title="Inbox" value={a.unread ? `${a.unread} unread` : "All caught up"} detail={a.email} />
      <Capability to={href.agent(a.name, "apps")} icon={<Plug className="size-4" />} title="Apps" value={apps.length ? `${plural(apps.length, "app")} connected` : "No apps yet"} detail={apps.length ? apps.map((c) => c.app).join(", ") : "Add the MCP URL to an MCP client"}>
        {apps.length ? (
          <div className="flex -space-x-1.5">
            {apps.slice(0, 5).map((c) => <span key={c.connection_name} className="grid size-6 place-items-center rounded-full bg-neutral-900 ring-2 ring-card"><AppLogo app={c.app} size={13} /></span>)}
          </div>
        ) : null}
      </Capability>
      <Capability to={href.agent(a.name, "wallet")} icon={<WalletIcon className="size-4" />} title="Wallet" value={w?.configured ? `${w.remaining_eth} ETH left` : "Not set up"} detail={w?.configured ? `of ${w.allowance_eth} ETH per ${w.period}` : "Grant a capped spend permission"}>
        {w?.configured ? <Meter value={allowance ? spent / allowance : 0} tone="brand" /> : null}
      </Capability>
    </div>
  );
}

/** The most recent tool calls and mail decisions. */
function ActivityCard({ agent: a }: Props) {
  const rows = a.logs.slice(0, 6);
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
        <div><CardTitle className="text-base">Recent activity</CardTitle><CardDescription>Every call is checked against ENS first.</CardDescription></div>
        <Button asChild size="sm" variant="ghost"><Link href={href.agent(a.name, "events")}>View all</Link></Button>
      </CardHeader>
      {rows.length ? (
        <ul className="divide-y divide-border-soft">
          {rows.map((l, i) => (
            <li key={i} className="flex items-center gap-3 px-5 py-3">
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", l.verdict === "ok" ? "bg-success-bg text-success" : "bg-destructive-bg text-destructive")}>
                {l.verdict === "ok" ? <ShieldCheck className="size-3.5" /> : <Activity className="size-3.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[12.5px]">{l.tool ?? l.kind}</div>
                <div className="truncate text-xs text-muted-foreground">{l.connection_name ? label(l.connection_name) : l.kind}{l.reason ? ` · ${l.reason}` : ""}</div>
              </div>
              <Verdict ok={l.verdict === "ok"}>{l.verdict === "ok" ? "Allowed" : "Blocked"}</Verdict>
              <span className="w-16 text-right text-xs whitespace-nowrap text-muted-foreground" title={fullTime(l.ts)}>{ago(l.ts)}</span>
            </li>
          ))}
        </ul>
      ) : <Empty icon={Activity}>No calls yet. Connect an app with the MCP endpoint above.</Empty>}
    </Card>
  );
}

function Record({ k, v, copy }: { k: string; v?: string; copy?: boolean }) {
  return (
    <div className="group flex h-8 items-center gap-3">
      <dt className="w-36 shrink-0 font-mono text-xs text-muted-foreground">{k}</dt>
      <dd className="min-w-0 flex-1 truncate font-mono text-[12.5px]" title={v}>{v || <span className="text-faint">not set</span>}</dd>
      <div className="w-7 opacity-0 transition-opacity group-hover:opacity-100">{copy && v ? <CopyButton value={v} /> : null}</div>
    </div>
  );
}

/** The ENS records behind the agent, grouped by what they control. */
function RecordsCard({ agent: a }: Props) {
  const r = a.records;
  const groups: [string, [string, string | undefined, boolean?][]][] = [
    ["Agent", [["agent-status", r["agent-status"] ? `${r["agent-status"]}${a.live ? "" : " · key role revoked"}` : undefined], ["agent-context", r["agent-context"]], ["agent-endpoint[mcp]", r["agent-endpoint[mcp]"], true]]],
    ["Contact and payments", [["email", r.email, true], ["agentflare-wallet", r["agentflare-wallet"], true]]],
    ["Ownership", [["owner", a.owner, true], ["resolver", a.resolver, true], ["agent key", a.agent_key, true]]],
  ];
  return (
    <Card id="records" className="gap-0 scroll-mt-6">
      <CardHeader className="border-b pb-4"><CardTitle className="text-base">ENS records</CardTitle><CardDescription>Read live from {a.name}.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 pt-4">
        {groups.map(([title, rows]) => (
          <section key={title} className="min-w-0">
            <h4 className="mb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">{title}</h4>
            <dl>{rows.map(([k, v, copy]) => <Record key={k} k={k} v={v} copy={copy} />)}</dl>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function LeaseCard(p: Props) {
  const { busy, run } = useAction(p), l = p.agent.lease;
  const [guardian, setGuardian] = useState("");
  if (!l) return null;
  const left = daysLeft(l.expiry), max = Math.floor(l.maxLease / DAY);
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4 border-b pb-4">
        <div>
          <CardTitle className="text-base">Lease and guardians</CardTitle>
          <CardDescription className="mt-1">The name is soulbound to <span className="font-mono">{short(l.registrar)}</span>. When the lease lapses it stops resolving and every call is refused. Guardians can switch the agent off, never on.</CardDescription>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => run("renew", { days: 30 }, "Lease renewed")}>Renew +30 days</Button>
      </CardHeader>
      <div className="grid gap-2 px-5 py-4">
        <div className="flex items-baseline justify-between text-sm">
          <span><span className="font-semibold tabular-nums">{left}</span> <span className="text-muted-foreground">of {max} days left</span></span>
          <span className="text-xs text-muted-foreground">Ends {fullTime(l.expiry)}</span>
        </div>
        <Meter value={max ? left / max : 0} tone={left < 7 ? "destructive" : "primary"} />
      </div>
      {l.guardians.length ? (
        <Table>
          <TableHeader><TableRow><TableHead className="pl-5">Guardian</TableHead><TableHead>Can</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {l.guardians.map((g) => (
              <TableRow key={g}>
                <TableCell className="pl-5 font-mono text-xs">{g}</TableCell><TableCell>Switch off</TableCell>
                <TableCell className="pr-5 text-right"><Button size="sm" variant="destructive" disabled={busy} onClick={() => run("set_guardian", { guardian: g, enabled: false }, "Guardian removed")}>Remove</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className="flex items-center gap-3 border-t border-border-soft px-5 py-3 text-sm text-muted-foreground">
          <Users className="size-4 shrink-0 text-faint" />No guardians yet. Add a teammate or a monitor bot that can switch the agent off.
        </div>
      )}
      <form className="flex gap-2 border-t px-5 py-4" onSubmit={(e) => { e.preventDefault(); run("set_guardian", { guardian: guardian.trim(), enabled: true }, "Guardian added").then(() => setGuardian("")); }}>
        <Input className="font-mono" placeholder="0x… guardian address" value={guardian} onChange={(e) => setGuardian(e.target.value)} />
        <Button type="submit" disabled={busy || !isAddress(guardian.trim())}>Add guardian</Button>
      </form>
    </Card>
  );
}

function AccountsCard(p: Props) {
  const { busy, run } = useAction(p), acc = p.agent.accounts ?? [];
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="flex flex-row items-start justify-between gap-4 border-b pb-4">
        <div>
          <CardTitle className="text-base">Verified accounts</CardTitle>
          <CardDescription className="mt-1">ENSIP-28 (Draft): accounts this name lists, each with an EIP-712 consent proof checked live.</CardDescription>
        </div>
        {acc.some((x) => x.verified) ? null : <Button disabled={busy} onClick={() => run("publish_accounts", {}, "Proof published")}>Publish agent-key proof</Button>}
      </CardHeader>
      {acc.length ? (
        <Table>
          <TableHeader><TableRow><TableHead className="pl-5">Chain</TableHead><TableHead>Account</TableHead><TableHead>Role</TableHead><TableHead>Proof expires</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {acc.map((x) => (
              <TableRow key={`${x.chainId}:${x.account}`}>
                <TableCell className="pl-5">{x.chainId === 11155111 ? "Sepolia" : x.chainId}</TableCell>
                <TableCell className="font-mono text-xs">{x.account}</TableCell>
                <TableCell>{x.account.toLowerCase() === p.agent.agent_key.toLowerCase() ? "Agent key" : "—"}</TableCell>
                <TableCell>{x.expiresAt ? new Date(x.expiresAt * 1000).toLocaleDateString() : "—"}</TableCell>
                <TableCell><Verdict ok={x.verified}>{x.verified ? "Verified" : x.reason || "Unverified"}</Verdict></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : <Empty>No accounts listed yet.</Empty>}
    </Card>
  );
}

export function AgentOverview(p: Props) {
  return (
    <div className="grid gap-5">
      <StatusPanel {...p} />
      <Capabilities {...p} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <ActivityCard {...p} />
        <RecordsCard {...p} />
      </div>
      <LeaseCard {...p} />
      <AccountsCard {...p} />
    </div>
  );
}
