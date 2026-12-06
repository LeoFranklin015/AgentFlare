"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AgentHeader } from "@/components/agent/header";
import { AgentOverview } from "@/components/agent/overview";
import { AgentWallet } from "@/components/agent/wallet";
import { Inbox } from "@/components/mail/inbox";
import { Empty, LineTabs } from "@/components/shared/bits";
import { AppsTable, EventsTable } from "@/components/shared/tables";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { label, parentOf } from "@/lib/format";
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
      <AgentHeader agent={a} />
      <LineTabs active={tab} tabs={tabs.map(([k, t]) => [k, t, href.agent(a.name, k)])} />
      {tab === "overview" ? <AgentOverview agent={a} onChange={refresh} /> : null}
      {tab === "apps" ? <Card className="py-0"><AppsTable connections={a.connections} onChange={refresh} /></Card> : null}
      {tab === "inbox" ? <Inbox agent={a.name} email={a.email} onRead={refresh} /> : null}
      {tab === "wallet" ? <AgentWallet agent={a} onChange={refresh} /> : null}
      {tab === "events" ? <Card className="py-0"><EventsTable logs={a.logs} /></Card> : null}
    </div>
  );
}
