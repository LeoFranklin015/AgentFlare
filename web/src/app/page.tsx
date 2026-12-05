"use client";
import Link from "next/link";
import { ClaimCard } from "@/components/home/claim-card";
import { Empty, PageHeader } from "@/components/shared/bits";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { plural } from "@/lib/format";
import { href } from "@/lib/routes";
import { useZones } from "@/lib/zones";

/** Home: claim a free name when the owner has none, and every name with its 24h traffic. */
export default function HomePage() {
  const { zones } = useZones();
  // Imported names are listed as zones; agents under a parent the owner does not hold (agentflare.eth) are listed one by one.
  const rows = (zones ?? []).flatMap((z) => z.imported
    ? [{ name: z.name, to: href.zone(z.name), kind: "Name", detail: plural(z.agents, "agent"), requests: z.requests, refused: z.refused }]
    : z.names.map((n) => ({ name: n.name, to: href.agent(n.name), kind: "Agent", detail: `under ${z.name}`, requests: n.requests, refused: n.refused })));
  const hasFree = zones?.some((z) => z.name === "agentflare.eth" && z.agents > 0);
  return (
    <div className="grid gap-6">
      <PageHeader title="Home" description="Identity, permissions and liveness live in ENS. Agentflare enforces them on every request." />
      {zones && !hasFree ? <ClaimCard /> : null}
      <Card className="py-0">
        {!zones ? <div className="grid gap-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)}</div> : rows.length ? (
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Type</TableHead><TableHead /><TableHead className="text-right">Requests (24h)</TableHead><TableHead className="text-right">Blocked</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.name}>
                  <TableCell><Link className="font-medium hover:underline" href={r.to}>{r.name}</Link></TableCell>
                  <TableCell><Badge variant="secondary">{r.kind}</Badge></TableCell>
                  <TableCell className="text-muted-foreground">{r.detail}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.requests}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.refused}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty>No names yet. Claim a free agent name above, or add an ENS name you own.</Empty>}
      </Card>
    </div>
  );
}
