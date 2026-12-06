"use client";
import { ArrowRight, BookOpen, Bot, Globe, Plug, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ClaimCard } from "@/components/home/claim-card";
import { ImportDialog } from "@/components/import-dialog";
import { Empty, PageHeader, Verdict } from "@/components/shared/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { label, parentOf, plural } from "@/lib/format";
import { href } from "@/lib/routes";
import type { ZoneSummary } from "@/lib/types";
import { useZones } from "@/lib/zones";
import { cn } from "@/lib/utils";

function Tile({ title, value, hint, bad }: { title: string; value: ReactNode; hint?: ReactNode; bad?: boolean }) {
  return (
    <div className="min-w-0 px-5 py-3.5">
      <div className="text-xs text-muted-foreground">{title}</div>
      <div className={cn("mt-0.5 text-xl font-semibold tabular-nums", bad && "text-destructive")}>{value}</div>
      {hint ? <div className="truncate text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

function Panel({ icon: Icon, title, count, action, children }: { icon: LucideIcon; title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      <header className="flex items-center gap-2.5 border-b border-border-soft px-5 py-3">
        <Icon className="size-4 text-muted-foreground" />
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {count !== undefined ? <span className="rounded-full bg-muted px-2 py-px text-xs font-semibold text-muted-foreground tabular-nums">{count}</span> : null}
        <div className="flex-1" />
        {action}
      </header>
      {children}
    </section>
  );
}

function Initial({ name, tone }: { name: string; tone: "domain" | "agent" }) {
  return (
    <div className={cn("grid size-8 shrink-0 place-items-center rounded-md text-[13px] font-bold", tone === "domain" ? "border bg-muted text-muted-foreground" : "bg-brand/10 text-brand ring-1 ring-brand/25")}>
      {tone === "agent" ? <Bot className="size-4" /> : name[0].toUpperCase()}
    </div>
  );
}

function Requests({ n, refused }: { n: number; refused: number }) {
  return (
    <div className="hidden w-32 text-right text-[13px] text-muted-foreground sm:block">
      <b className="text-foreground tabular-nums">{n}</b> requests
      {refused ? <div className="text-xs text-destructive">{refused} blocked</div> : <div className="text-xs">last 24h</div>}
    </div>
  );
}

function DomainRow({ z }: { z: ZoneSummary }) {
  const shared = z.shared && !z.imported;
  return (
    <Link href={href.zone(z.name)} className="flex items-center gap-3.5 border-b border-border-soft px-5 py-3 last:border-b-0 hover:bg-[#fafafa] hover:no-underline">
      <Initial name={z.name} tone="domain" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2"><span className="truncate font-semibold text-primary">{z.name}</span>{shared ? <Verdict>View only (demo)</Verdict> : <Verdict ok>Imported</Verdict>}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">{shared ? `Demo name · ${plural(z.all_agents ?? 0, "agent")} from every account` : `ENSv2 · Sepolia · ${plural(z.agents, "agent")}`}</div>
      </div>
      {shared ? <Requests n={z.all_requests ?? 0} refused={0} /> : <Requests n={z.requests} refused={z.refused} />}
    </Link>
  );
}

/** Account home: the domains the owner runs agents under, and the agents themselves. */
export default function HomePage() {
  const { zones } = useZones();
  const [query, setQuery] = useState(""), [importing, setImporting] = useState(false);
  const q = query.trim().toLowerCase();
  const domains = (zones ?? []).filter((z) => z.imported || z.shared), agents = (zones ?? []).flatMap((z) => z.names);
  const shownAgents = agents.filter((a) => a.name.includes(q)), shownDomains = domains.filter((d) => d.name.includes(q));
  const requests = agents.reduce((s, a) => s + a.requests, 0), refused = agents.reduce((s, a) => s + a.refused, 0);
  const hasFree = zones?.some((z) => z.shared && z.agents > 0);
  return (
    <div>
      <PageHeader title="Account home" description="Your domains and agents. Every request and every email is checked against ENS at the edge."
        actions={<>
          <Input className="h-9 w-full sm:w-60" placeholder="Search domains and agents…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button variant="outline" onClick={() => setImporting(true)}><Plus className="size-3.5" />Import a name</Button>
        </>} />
      <div className="mb-5 grid grid-cols-2 divide-x divide-border-soft overflow-hidden rounded-lg border bg-card lg:grid-cols-4">
        <Tile title="Domains" value={zones ? domains.length : "—"} hint={`${domains.filter((d) => d.imported).length} imported`} />
        <Tile title="Your agents" value={zones ? agents.length : "—"} hint="across all domains" />
        <Tile title="Requests (24h)" value={zones ? requests : "—"} hint="tool calls and mail" />
        <Tile title="Blocked (24h)" value={zones ? refused : "—"} bad={refused > 0} hint={refused ? "see security events" : "nothing blocked"} />
      </div>
      {zones && !hasFree ? <ClaimCard /> : null}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel icon={Globe} title="Domains" count={domains.length} action={<Button size="sm" variant="ghost" onClick={() => setImporting(true)}><Plus className="size-3.5" />Import</Button>}>
          {!zones ? <div className="grid gap-2 p-5">{[0, 1].map((i) => <Skeleton key={i} className="h-10" />)}</div>
            : shownDomains.length ? shownDomains.map((z) => <DomainRow key={z.name} z={z} />)
            : <Empty icon={Globe}>{domains.length ? "No domains match." : "Import an ENSv2 name you own to run agents under it."}</Empty>}
        </Panel>
        <Panel icon={Bot} title="Your agents" count={agents.length} action={<Button size="sm" variant="ghost" asChild><Link href={href.agents()}>View all<ArrowRight className="size-3.5" /></Link></Button>}>
          {!zones ? <div className="grid gap-2 p-5">{[0, 1].map((i) => <Skeleton key={i} className="h-10" />)}</div>
            : shownAgents.length ? shownAgents.map((a) => (
              <Link key={a.name} href={href.agent(a.name)} className="flex items-center gap-3.5 border-b border-border-soft px-5 py-3 last:border-b-0 hover:bg-[#fafafa] hover:no-underline">
                <Initial name={a.name} tone="agent" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-primary">{label(a.name)}<span className="font-normal text-muted-foreground">.{parentOf(a.name)}</span></div>
                  <div className="mt-0.5 text-xs text-muted-foreground">Agent under {parentOf(a.name)}</div>
                </div>
                <Requests n={a.requests} refused={a.refused} />
              </Link>
            ))
            : <Empty icon={Bot}>{agents.length ? "No agents match." : "No agents yet. Claim a free agentflare.eth name, or create one under a domain you imported."}</Empty>}
        </Panel>
      </div>
      <h2 className="mt-8 mb-3 text-[15px] font-semibold">Get started</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <GetStarted icon={Globe} title="Bring your own ENS name" text="Import an ENSv2 name and grant Agentflare's operator roles to run agents under it." action="Import a name" onClick={() => setImporting(true)} />
        <GetStarted icon={Plug} title="Connect an AI app" text="Add an agent's MCP endpoint to Claude, ChatGPT or Grok. The app signs in with OAuth and you approve its scopes." action="View agents" to={href.agents()} />
        <GetStarted icon={BookOpen} title="How the edge checks work" text="Every tool call and email is checked live against ENS: the agent is live, the lease is valid and the app holds the scope." action="Security events" to={domains[0] ? href.zone(domains[0].name, "security") : undefined} />
      </div>
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}

function GetStarted({ icon: Icon, title, text, action, to, onClick }: { icon: LucideIcon; title: string; text: string; action: string; to?: string; onClick?: () => void }) {
  return (
    <div className="flex flex-col rounded-lg border bg-card p-4">
      <div className="mb-2.5 grid size-8 place-items-center rounded-md bg-accent"><Icon className="size-4 text-primary" /></div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-1 mb-3 flex-1 text-[13px] text-muted-foreground">{text}</p>
      {onClick ? <button onClick={onClick} className="self-start text-sm font-semibold text-primary hover:underline">{action} →</button>
        : to ? <Link href={to} className="self-start text-sm font-semibold text-primary hover:underline">{action} →</Link> : null}
    </div>
  );
}
