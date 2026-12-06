"use client";
import { Plug, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago, fullTime, label, short } from "@/lib/format";
import { useOwnerTx } from "@/lib/owner-tx";
import type { AppSpend, Connection, LogRow } from "@/lib/types";
import { AppMark } from "@/components/agent/brand";
import { Empty, Verdict } from "./bits";

const PAGE = 25;

/** Security events (MCP and mail decisions); `showAgent` adds the agent column on zone pages. */
export function EventsTable({ logs, showAgent }: { logs: LogRow[]; showAgent?: boolean }) {
  const [filter, setFilter] = useState<"all" | "refused">("all"), [shown, setShown] = useState(PAGE);
  const all = filter === "all" ? logs : logs.filter((l) => l.verdict === "refused"), rows = all.slice(0, shown);
  return (
    <div>
      <div className="flex gap-2 border-b p-3">
        {(["all", "refused"] as const).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? "secondary" : "ghost"} onClick={() => { setFilter(f); setShown(PAGE); }}>{f === "all" ? `All (${logs.length})` : `Blocked (${logs.filter((l) => l.verdict === "refused").length})`}</Button>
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
      {all.length > shown ? (
        <div className="flex items-center justify-center gap-3 border-t p-3 text-sm text-muted-foreground">
          Showing {shown} of {all.length}<Button size="sm" variant="outline" onClick={() => setShown(shown + PAGE)}>Show more</Button>
        </div>
      ) : null}
    </div>
  );
}

const STATUS: Record<string, string> = { active: "Active", app_revoked: "Revoked", agent_revoked: "Agent off" };
/** Short decimal for caps: four places, or two significant digits below 0.001. */
const amount = (v: string) => { const n = Number(v); return !n ? "0" : n < 0.001 ? n.toPrecision(2) : String(Number(n.toFixed(4))); };

/** The app's own daily caps as one bar per token: what is left today out of the cap. */
function SpendCaps({ spend }: { spend: AppSpend }) {
  return (
    <div className="grid w-52 gap-2" title={`Session key ${spend.session_key} on ${spend.chain}, until ${fullTime(spend.expires_at)}`}>
      {spend.spends.map((s) => {
        const cap = Number(s.allowance), left = Number(s.remaining);
        return (
          <div key={s.token}>
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-semibold">{s.token}</span>
              <span className="text-muted-foreground tabular-nums"><b className="font-semibold text-foreground">{amount(s.remaining)}</b> / {amount(s.allowance)} left</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand" style={{ width: `${cap ? Math.min(100, (left / cap) * 100) : 0}%` }} /></div>
          </div>
        );
      })}
      <div className="font-mono text-[11px] text-muted-foreground">key {short(spend.session_key)} · resets daily</div>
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
              <TableCell>{c.spend ? <SpendCaps spend={c.spend} /> : <span className="text-[13px] text-muted-foreground">{c.scopes.includes("wallet:spend") ? "Agent's daily allowance" : "No spending"}</span>}</TableCell>
              <TableCell><Verdict ok={active}>{STATUS[c.status] ?? c.status}</Verdict></TableCell>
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
