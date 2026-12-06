"use client";
import { LineChart, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AgentsTable } from "@/components/shared/agents-table";
import { Empty, HourlyChart, KeyValues, Stat, Verdict } from "@/components/shared/bits";
import { AppsTable, EventsTable } from "@/components/shared/tables";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { ago, errorText, fullTime, label, short } from "@/lib/format";
import { href } from "@/lib/routes";
import type { Zone } from "@/lib/types";
import { useZones } from "@/lib/zones";

const totals = (z: Zone) => {
  const ok = z.hourly.reduce((s, h) => s + h.ok, 0), refused = z.hourly.reduce((s, h) => s + h.refused, 0);
  return { requests: ok + refused, refused, mail: z.mail.filter((m) => m.received_at > Date.now() / 1000 - 86400).length };
};

function Tiles({ z }: { z: Zone }) {
  const t = totals(z);
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Agents live" value={`${z.agents.filter((a) => a.live).length}/${z.agents.length}`} />
      <Stat label="Requests (24h)" value={t.requests} />
      <Stat label="Blocked (24h)" value={t.refused} bad={t.refused > 0} />
      <Stat label="Mail (24h)" value={t.mail} />
    </div>
  );
}

function Traffic({ z }: { z: Zone }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Traffic, last 24 hours</CardTitle></CardHeader>
      <CardContent>{z.hourly.length ? <HourlyChart hourly={z.hourly} /> : <Empty icon={LineChart}>No traffic yet.</Empty>}</CardContent>
    </Card>
  );
}

function Details({ z, stacked }: { z: Zone; stacked?: boolean }) {
  const zoneHost = z.name.replace(/\.eth$/, "").replaceAll(".", "-");
  return (
    <Card>
      <CardHeader><CardTitle>Name details</CardTitle></CardHeader>
      <CardContent>
        <KeyValues stacked={stacked} rows={[
          ["Owner", z.owner && short(z.owner), z.owner ?? undefined], ["Your role", z.role], ["Subregistry", z.subregistry && short(z.subregistry), z.subregistry ?? undefined],
          ["Universal resolver", short(z.universal_resolver), z.universal_resolver], ["Expires", z.expiry ? new Date(z.expiry * 1000).toLocaleDateString() : "—"],
          ["Agent endpoint", `https://<agent>--${zoneHost}.${z.edge_domain}/mcp`], ["Agent email", `<agent>.${zoneHost}@${z.mail_domain}`],
        ]} />
      </CardContent>
    </Card>
  );
}

export function Overview({ z }: { z: Zone }) {
  const actions: [string, string][] = [["Create agent", href.create(z.name)], ["Read agent email", href.zone(z.name, "email")], ["Review connected apps", href.zone(z.name, "apps")], ["Security events", href.zone(z.name, "security")]];
  return (
    <div className="grid gap-4">
      <Tiles z={z} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          <Traffic z={z} />
          <Card className="py-0">
            <div className="flex items-center justify-between border-b border-border-soft px-5 py-3.5">
              <h3 className="text-[15px] font-semibold">Agents</h3>
              <Button size="sm" asChild><Link href={href.create(z.name)}>Create agent</Link></Button>
            </div>
            <AgentsTable compact agents={z.agents.slice(0, 5)} />
          </Card>
        </div>
        <div className="grid gap-4">
          <Card className="gap-2 px-5">
            <h3 className="text-[15px] font-semibold">Quick actions</h3>
            {actions.map(([t, to]) => <Link key={t} href={to} className="border-b border-border-soft py-1.5 text-sm text-primary last:border-b-0 hover:underline">{t}</Link>)}
          </Card>
          <Details z={z} stacked />
        </div>
      </div>
    </div>
  );
}

export function Agents({ z }: { z: Zone }) {
  return <Card className="py-0"><AgentsTable agents={z.agents} search /></Card>;
}

export function Email({ z }: { z: Zone }) {
  return (
    <Card className="py-0">
      {z.mail.length ? (
        <Table>
          <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Agent</TableHead><TableHead>Direction</TableHead><TableHead>From / To</TableHead><TableHead>Subject</TableHead><TableHead>Code</TableHead></TableRow></TableHeader>
          <TableBody>
            {z.mail.map((m) => (
              <TableRow key={m.id}>
                <TableCell title={fullTime(m.received_at)}>{ago(m.received_at)}</TableCell>
                <TableCell>{m.agent_name ? <Link className="hover:underline" href={href.agent(m.agent_name, "inbox")}>{label(m.agent_name)}</Link> : "—"}</TableCell>
                <TableCell>{m.direction === "in" ? <Verdict ok>Received</Verdict> : <Verdict>Sent</Verdict>}</TableCell>
                <TableCell className="font-mono text-xs">{m.direction === "in" ? m.from_addr : m.to_addr}</TableCell>
                <TableCell className="max-w-80 truncate">{m.subject || "(no subject)"}</TableCell>
                <TableCell>{m.otp_code ? <code className="rounded border border-brand/40 bg-brand/5 px-1.5 py-0.5 font-mono text-xs text-brand">{m.otp_code}</code> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : <Empty icon={Mail}>No mail yet.</Empty>}
    </Card>
  );
}

export function Apps({ z, onChange }: { z: Zone; onChange: () => void }) {
  return <Card className="py-0"><AppsTable connections={z.connections} showAgent onChange={onChange} /></Card>;
}

export function Security({ z }: { z: Zone }) {
  return <Card className="py-0"><EventsTable logs={z.logs} showAgent /></Card>;
}

export function Analytics({ z }: { z: Zone }) {
  return (
    <div className="grid gap-6">
      <Tiles z={z} />
      <Traffic z={z} />
      <Card className="py-0">
        <div className="border-b p-4 font-medium">Top tools (24h)</div>
        {z.tools.length ? (
          <Table>
            <TableHeader><TableRow><TableHead>Tool</TableHead><TableHead>Kind</TableHead><TableHead className="text-right">Allowed</TableHead><TableHead className="text-right">Blocked</TableHead></TableRow></TableHeader>
            <TableBody>{z.tools.map((t) => <TableRow key={t.kind + t.tool}><TableCell className="font-mono text-xs">{t.tool || "—"}</TableCell><TableCell>{t.kind}</TableCell><TableCell className="text-right">{t.ok}</TableCell><TableCell className="text-right">{t.refused}</TableCell></TableRow>)}</TableBody>
          </Table>
        ) : <Empty>No tool calls yet.</Empty>}
      </Card>
    </div>
  );
}

export function Settings({ z }: { z: Zone }) {
  const router = useRouter(), { refresh } = useZones();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!confirm(`Remove ${z.name} from Agentflare? Its ENS records and agents stay on-chain.`)) return;
    setBusy(true);
    try { await api(`/api/zones/${z.name}`, { method: "DELETE" }); await refresh(); toast.success(`${z.name} removed`); router.push(href.home()); }
    catch (e) { toast.error(errorText(e)); setBusy(false); }
  };
  return (
    <div className="grid gap-6">
      <Details z={z} />
      <Card>
        <CardHeader><CardTitle className="text-base">Remove name</CardTitle></CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">Removes the name from this console. Nothing changes on-chain.</p>
          <Button variant="destructive" disabled={busy} onClick={remove}>Remove</Button>
        </CardContent>
      </Card>
    </div>
  );
}
