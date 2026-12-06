"use client";
import { Plug, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, fullTime, label, short } from "@/lib/format";
import { useOwnerTx } from "@/lib/owner-tx";
import type { Connection, LogRow } from "@/lib/types";
import { AppMark } from "@/components/agent/brand";
import { Empty, Verdict } from "./bits";

/** Security events (MCP and mail decisions); `showAgent` adds the agent column on zone pages. */
export function EventsTable({ logs, showAgent }: { logs: LogRow[]; showAgent?: boolean }) {
  const [filter, setFilter] = useState<"all" | "refused">("all");
  const rows = filter === "all" ? logs : logs.filter((l) => l.verdict === "refused");
  return (
    <div>
      <div className="flex gap-2 border-b p-3">
        {(["all", "refused"] as const).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? "secondary" : "ghost"} onClick={() => setFilter(f)}>{f === "all" ? "All" : "Blocked"}</Button>
        ))}
      </div>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow><TableHead>Time</TableHead>{showAgent ? <TableHead>Agent</TableHead> : null}<TableHead>App</TableHead><TableHead>Event</TableHead><TableHead>Verdict</TableHead><TableHead>Reason</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l, i) => (
              <TableRow key={i}>
                <TableCell title={fullTime(l.ts)} className="whitespace-nowrap">{ago(l.ts)}</TableCell>
                {showAgent ? <TableCell>{l.agent_name ? label(l.agent_name) : "—"}</TableCell> : null}
                <TableCell>{l.connection_name ? label(l.connection_name) : "—"}</TableCell>
                <TableCell className="font-mono text-xs">{l.kind}{l.tool ? ` · ${l.tool}` : ""}</TableCell>
                <TableCell><Verdict ok={l.verdict === "ok"}>{l.verdict === "ok" ? "Allowed" : "Blocked"}</Verdict></TableCell>
                <TableCell className="max-w-72 truncate text-muted-foreground" title={l.reason ?? ""}>{l.reason ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : <Empty icon={ShieldCheck}>No events yet.</Empty>}
    </div>
  );
}

/** App connections with their ENS scopes; Revoke and Restore rewrite the scopes record on-chain (own agents only). */
export function AppsTable({ connections, showAgent, onChange }: { connections: Connection[]; showAgent?: boolean; onChange: () => void }) {
  const { action } = useOwnerTx();
  const [busy, setBusy] = useState<string | null>(null);
  if (!connections.length) return <Empty icon={Plug}>No apps connected yet. Add the agent&apos;s MCP URL to an MCP client to connect one.</Empty>;
  const run = async (c: Connection, act: "revoke_app" | "restore_app") => {
    const agent = c.agent_name ?? c.connection_name.split(".").slice(1).join(".");
    setBusy(c.connection_name);
    if (await action(agent, act, { connection: c.connection_name }, act === "revoke_app" ? "App revoked" : "App restored")) onChange();
    setBusy(null);
  };
  return (
    <Table>
      <TableHeader>
        <TableRow><TableHead>App</TableHead>{showAgent ? <TableHead>Agent</TableHead> : null}<TableHead>Scopes</TableHead><TableHead>Spend limit</TableHead><TableHead>Status</TableHead><TableHead>Connected</TableHead><TableHead /></TableRow>
      </TableHeader>
      <TableBody>
        {connections.map((c) => {
          const active = c.status === "active";
          return (
            <TableRow key={c.connection_name}>
              <TableCell>
                <div className="flex items-center gap-3">
                  <AppMark app={c.app} />
                  <div className="min-w-0"><div className="font-medium">{c.app}</div><div className="font-mono text-xs text-muted-foreground">{c.connection_name}</div></div>
                </div>
              </TableCell>
              {showAgent ? <TableCell>{c.agent_name ? label(c.agent_name) : "—"}</TableCell> : null}
              <TableCell className="max-w-64"><div className="flex flex-wrap gap-1">{c.scopes.length ? c.scopes.map((s) => <code key={s} className="rounded bg-muted px-1.5 py-0.5 text-xs">{s}</code>) : <span className="text-muted-foreground">none</span>}</div></TableCell>
              <TableCell className="whitespace-nowrap">{c.spend ? (
                <div title={`Session key ${c.spend.session_key} on ${c.spend.chain}, until ${fullTime(c.spend.expires_at)}`}>
                  {c.spend.spends.map((s) => <div key={s.token} className="text-sm">{s.remaining} of {s.allowance} {s.token} left today</div>)}
                  <div className="font-mono text-xs text-muted-foreground">key {short(c.spend.session_key)} · {c.spend.calls} allowed {c.spend.calls === 1 ? "call" : "calls"}</div>
                </div>
              ) : <span className="text-muted-foreground">Agent allowance</span>}</TableCell>
              <TableCell><Verdict ok={active}>{c.status}</Verdict></TableCell>
              <TableCell title={fullTime(c.created_at)}>{ago(c.created_at)}</TableCell>
              <TableCell className="text-right">
                {c.confirmed && c.mine !== false ? (
                  <Button size="sm" variant={active ? "destructive" : "outline"} disabled={busy === c.connection_name} onClick={() => run(c, active ? "revoke_app" : "restore_app")}>{active ? "Revoke" : "Restore"}</Button>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
