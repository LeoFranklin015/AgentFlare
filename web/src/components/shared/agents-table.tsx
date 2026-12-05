"use client";
import Link from "next/link";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { href } from "@/lib/routes";
import { CopyButton, Empty, LiveBadge } from "./bits";

interface Row { name: string; live: boolean; connections: number; unread: number; email: string; mcp_url: string }

export function AgentsTable({ agents, search }: { agents: Row[]; search?: boolean }) {
  const [q, setQ] = useState("");
  const rows = agents.filter((a) => a.name.includes(q.trim().toLowerCase()));
  return (
    <div>
      {search ? <div className="border-b p-3"><Input placeholder="Search agents" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" /></div> : null}
      {rows.length ? (
        <Table>
          <TableHeader><TableRow><TableHead>Agent</TableHead><TableHead>Status</TableHead><TableHead>MCP endpoint</TableHead><TableHead>Email</TableHead><TableHead className="text-right">Apps</TableHead><TableHead className="text-right">Unread</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.name}>
                <TableCell><Link className="font-medium hover:underline" href={href.agent(a.name)}>{a.name}</Link></TableCell>
                <TableCell><LiveBadge live={a.live} /></TableCell>
                <TableCell><div className="flex items-center gap-1 font-mono text-xs">{a.mcp_url}<CopyButton value={a.mcp_url} /></div></TableCell>
                <TableCell><div className="flex items-center gap-1 font-mono text-xs">{a.email}<CopyButton value={a.email} /></div></TableCell>
                <TableCell className="text-right tabular-nums">{a.connections}</TableCell>
                <TableCell className="text-right tabular-nums">{a.unread}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : <Empty>{agents.length ? "No agents match." : "No agents yet."}</Empty>}
    </div>
  );
}
