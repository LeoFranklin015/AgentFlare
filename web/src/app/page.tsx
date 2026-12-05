"use client";
import { BookOpen, Globe, Plug, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ClaimCard } from "@/components/home/claim-card";
import { ImportDialog } from "@/components/import-dialog";
import { Empty, PageHeader, Status } from "@/components/shared/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { plural } from "@/lib/format";
import { href } from "@/lib/routes";
import { useZones } from "@/lib/zones";

/** Account home: every name the owner runs agents under, Cloudflare zone-list style. */
export default function HomePage() {
  const { zones } = useZones();
  const [query, setQuery] = useState(""), [importing, setImporting] = useState(false);
  // Imported names are listed as zones; agents under a parent the owner does not hold (agentflare.eth) are listed one by one.
  const rows = (zones ?? []).flatMap((z) => z.imported
    ? [{ name: z.name, to: href.zone(z.name), sub: "ENSv2 · Sepolia", agents: z.agents as number | null, requests: z.requests, refused: z.refused }]
    : z.names.map((n) => ({ name: n.name, to: href.agent(n.name), sub: `Agent under ${z.name}`, agents: null, requests: n.requests, refused: n.refused })));
  const shown = rows.filter((r) => r.name.includes(query.trim().toLowerCase()));
  const hasFree = zones?.some((z) => z.name === "agentflare.eth" && z.agents > 0);
  return (
    <div>
      <PageHeader title="Account home" description="ENS names whose agents run through Agentflare. Every request and every email is checked against ENS at the edge."
        actions={<Button variant="outline" onClick={() => setImporting(true)}><Plus className="size-3.5" />Import a name</Button>} />
      {zones && !hasFree ? <ClaimCard /> : null}
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center gap-2.5 border-b border-border-soft px-5 py-3.5">
          <Input className="w-72" placeholder="Search names…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="flex-1" />
          <span className="text-[13.5px] text-muted-foreground">{plural(shown.length, "name")}</span>
        </div>
        {!zones ? <div className="grid gap-2 p-5">{[0, 1].map((i) => <Skeleton key={i} className="h-10" />)}</div> : shown.length ? shown.map((r) => (
          <Link key={r.name} href={r.to} className="flex items-center gap-4 border-b border-border-soft px-5 py-4 last:border-b-0 hover:bg-[#fafafa] hover:no-underline">
            <div className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted font-bold text-muted-foreground">{r.name[0].toUpperCase()}</div>
            <div className="min-w-0">
              <div className="truncate text-base font-semibold text-primary">{r.name}</div>
              <div className="mt-0.5 flex gap-3.5 text-[13px] text-muted-foreground"><Status ok>Active</Status><span>{r.sub}</span></div>
            </div>
            <div className="flex-1" />
            {r.agents !== null ? <div className="text-right text-[13px] text-muted-foreground"><b className="text-[15px] text-foreground">{r.agents}</b> {plural(r.agents, "agent").replace(/^\d+ /, "")}</div> : null}
            <div className="w-40 text-right text-[13px] text-muted-foreground">
              <b className="text-[15px] text-foreground">{r.requests}</b> requests (24h)
              {r.refused ? <div className="text-destructive">{r.refused} blocked</div> : null}
            </div>
          </Link>
        )) : <Empty>{rows.length ? "No names match." : "No names yet. Claim a free agentflare.eth name above, or import an ENSv2 name you own."}</Empty>}
      </div>
      <h2 className="mt-8 mb-3 text-base font-semibold">Get started</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <GetStarted icon={Globe} title="Bring your own ENS name" text="Import an ENSv2 name and grant Agentflare's operator roles to run agents under it." action="Import a name" onClick={() => setImporting(true)} />
        <GetStarted icon={Plug} title="Connect an AI app" text="Add an agent's MCP endpoint to Claude, ChatGPT or Cursor. The app signs in with OAuth and you approve its scopes." action="View agents" to={href.agents()} />
        <GetStarted icon={BookOpen} title="How the edge checks work" text="Every tool call and email is checked live against ENS: the agent is live, the lease is valid and the app holds the scope." action="Security events" to={zones?.[0] ? href.zone(zones[0].name, "security") : undefined} />
      </div>
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}

function GetStarted({ icon: Icon, title, text, action, to, onClick }: { icon: LucideIcon; title: string; text: string; action: string; to?: string; onClick?: () => void }) {
  return (
    <div className="flex flex-col rounded-lg border bg-card p-5">
      <div className="mb-3 grid size-9 place-items-center rounded-md bg-accent"><Icon className="size-4.5 text-primary" /></div>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 mb-4 flex-1 text-[13px] text-muted-foreground">{text}</p>
      {onClick ? <button onClick={onClick} className="self-start text-sm font-semibold text-primary hover:underline">{action} →</button>
        : to ? <Link href={to} className="self-start text-sm font-semibold text-primary hover:underline">{action} →</Link> : null}
    </div>
  );
}
