"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AgentOverview } from "@/components/agent/overview";
import { AgentWallet } from "@/components/agent/wallet";
import { Inbox } from "@/components/mail/inbox";
import { Empty, LiveBadge, PageHeader } from "@/components/shared/bits";
import { AppsTable, EventsTable } from "@/components/shared/tables";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { label, parentOf } from "@/lib/format";
import { href, type AgentTab } from "@/lib/routes";
import type { Agent } from "@/lib/types";
import { useApi } from "@/lib/use-api";

export default function AgentPage() {
  const q = useSearchParams(), name = q.get("name") ?? "", tab = (q.get("tab") ?? "overview") as AgentTab;
  const { data: a, error, refresh } = useApi<Agent>(name ? `/api/agents/${name}` : null, 30_000);
  if (error) return <Empty>{error}</Empty>;
  if (!a) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /></div>;
  const tabs: [AgentTab, string][] = [["overview", "Overview"], ["apps", `Apps (${a.connections.length})`], ["inbox", a.unread ? `Inbox (${a.unread})` : "Inbox"], ["wallet", "Wallet"], ["events", "Security events"]];
  const zone = parentOf(a.name);
  return (
    <div>
      <nav className="mb-3 flex gap-1 text-sm text-muted-foreground">
        <Link className="hover:text-foreground" href={href.zone(zone)}>{zone}</Link><span>/</span>
        <Link className="hover:text-foreground" href={href.zone(zone, "agents")}>Agents</Link><span>/</span><span className="text-foreground">{label(a.name)}</span>
      </nav>
      <PageHeader title={a.name} badges={<><LiveBadge live={a.live} /><Badge variant="outline">Agent</Badge></>} description="Identity, permissions and liveness live in ENS. Agentflare enforces them on every request." />
      <Tabs value={tab} className="mb-6">
        <TabsList>{tabs.map(([k, t]) => <TabsTrigger key={k} value={k} asChild><Link href={href.agent(a.name, k)}>{t}</Link></TabsTrigger>)}</TabsList>
      </Tabs>
      {tab === "overview" ? <AgentOverview agent={a} onChange={refresh} /> : null}
      {tab === "apps" ? <Card className="py-0"><AppsTable connections={a.connections} onChange={refresh} /></Card> : null}
      {tab === "inbox" ? <Inbox agent={a.name} email={a.email} onRead={refresh} /> : null}
      {tab === "wallet" ? <AgentWallet agent={a} onChange={refresh} /> : null}
      {tab === "events" ? <Card className="py-0"><EventsTable logs={a.logs} /></Card> : null}
    </div>
  );
}
