"use client";
import { Bot } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { href } from "@/lib/routes";
import { CopyButton, Empty, LiveBadge, Verdict } from "./bits";

interface Row { name: string; mine?: boolean; live: boolean; connections: number; unread: number; email: string; mcp_url: string }

export function AgentsTable({ agents, search, compact }: { agents: Row[]; search?: boolean; compact?: boolean }) {
  const [q, setQ] = useState("");
  const rows = agents.filter((a) => a.name.includes(q.trim().toLowerCase()));
  return (
    <div>
      {search ? <div className="border-b p-3"><Input placeholder="Search agents" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" /></div> : null}
      {rows.length ? (
        <Table>
          <TableHeader><TableRow><TableHead>Agent</TableHead><TableHead>Status</TableHead>{compact ? null : <TableHead>MCP endpoint</TableHead>}<TableHead className="text-right">Apps</TableHead><TableHead className="text-right">Unread</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.name}>
                <TableCell>{a.mine === false ? <span className="font-semibold">{a.name}</span> : <Link className="font-semibold text-primary hover:underline" href={href.agent(a.name)}>{a.name}</Link>}<div className="flex items-center gap-1 text-xs text-muted-foreground">{a.email}<CopyButton value={a.email} /></div></TableCell>
                <TableCell><div className="flex items-center gap-2"><LiveBadge live={a.live} />{a.mine === false ? <Verdict>View only</Verdict> : null}</div></TableCell>
                {compact ? null : <TableCell><div className="flex items-center gap-1 font-mono text-xs"><span className="max-w-56 truncate">{a.mcp_url.replace(/^https:\/\//, "")}</span><CopyButton value={a.mcp_url} /></div></TableCell>}
                <TableCell className="text-right tabular-nums">{a.connections}</TableCell>
                <TableCell className="text-right tabular-nums">{a.unread}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : <Empty icon={Bot}>{agents.length ? "No agents match." : "No agents yet."}</Empty>}
    </div>
  );
}
