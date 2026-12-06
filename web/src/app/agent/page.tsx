"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AgentOverview } from "@/components/agent/overview";
import { AgentWallet } from "@/components/agent/wallet";
import { Inbox } from "@/components/mail/inbox";
import { CopyButton, Empty, LineTabs, LiveBadge, PageHeader, Verdict } from "@/components/shared/bits";
import { AppsTable, EventsTable } from "@/components/shared/tables";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { label, parentOf, short } from "@/lib/format";
import { href, type AgentTab } from "@/lib/routes";
import type { Agent } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { useZones } from "@/lib/zones";

export default function AgentPage() {
  const q = useSearchParams(), name = q.get("name") ?? "", tab = (q.get("tab") ?? "overview") as AgentTab;
  const { data: a, error, refresh } = useApi<Agent>(name ? `/api/agents/${name}` : null, 30_000);
  const { zones } = useZones();
  if (error) return <Empty>{error}</Empty>;
  if (!a) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /></div>;
  const tabs: [AgentTab, string][] = [["overview", "Overview"], ["apps", `Apps (${a.connections.length})`], ["inbox", a.unread ? `Inbox (${a.unread})` : "Inbox"], ["wallet", "Wallet"], ["events", "Security events"]];
  const zone = parentOf(a.name);
  return (
    <div>
      <nav className="mb-3 flex gap-1 text-sm text-muted-foreground">
        {zones?.find((z) => z.name === zone)?.imported ? <>
          <Link className="hover:text-foreground" href={href.zone(zone)}>{zone}</Link><span>/</span>
          <Link className="hover:text-foreground" href={href.zone(zone, "agents")}>Agents</Link><span>/</span>
        </> : <><Link className="hover:text-foreground" href={href.home()}>Account home</Link><span>/</span></>}
        <span className="text-foreground">{label(a.name)}</span>
      </nav>
      <PageHeader title={a.name} badges={<><LiveBadge live={a.live} /><Verdict>Agent</Verdict></>} description="Identity, permissions and liveness live in ENS. Agentflare enforces them on every request." />
      <div className="mb-5 grid overflow-hidden rounded-lg border bg-card sm:grid-cols-2 xl:grid-cols-4">
        {([
          ["MCP endpoint", a.mcp_url.replace(/^https:\/\//, ""), a.mcp_url],
          ["Email", a.email, a.email],
          ["Agent key", short(a.agent_key), a.agent_key],
          ["Lease", a.lease ? `${Math.max(0, Math.floor((a.lease.expiry * 1000 - Date.now()) / 86_400_000))} days left` : "Not leased", undefined],
        ] as const).map(([k, v, copy]) => (
          <div key={k} className="min-w-0 border-b border-border-soft px-4 py-3 sm:border-r xl:border-b-0">
            <div className="text-xs text-muted-foreground">{k}</div>
            <div className="flex items-center gap-1 font-mono text-[12.5px]"><span className="truncate">{v}</span>{copy ? <CopyButton value={copy} /> : null}</div>
          </div>
        ))}
      </div>
      <LineTabs active={tab} tabs={tabs.map(([k, t]) => [k, t, href.agent(a.name, k)])} />
      {tab === "overview" ? <AgentOverview agent={a} onChange={refresh} /> : null}
      {tab === "apps" ? <Card className="py-0"><AppsTable connections={a.connections} onChange={refresh} /></Card> : null}
      {tab === "inbox" ? <Inbox agent={a.name} email={a.email} onRead={refresh} /> : null}
      {tab === "wallet" ? <AgentWallet agent={a} onChange={refresh} /> : null}
      {tab === "events" ? <Card className="py-0"><EventsTable logs={a.logs} /></Card> : null}
    </div>
  );
}
