"use client";
import { AtSign, Bot, KeyRound, Plug } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CopyButton, LiveBadge, Verdict } from "@/components/shared/bits";
import { Card } from "@/components/ui/card";
import { label, parentOf, short } from "@/lib/format";
import type { Agent } from "@/lib/types";
import { cn } from "@/lib/utils";

function Endpoint({ icon: Icon, title, value, copy }: { icon: LucideIcon; title: string; value: string; copy: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-5 py-3">
      <Icon className="size-4 shrink-0 text-faint" />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">{title}</div>
        <div className="truncate font-mono text-[12.5px]" title={copy}>{value}</div>
      </div>
      <CopyButton value={copy} />
    </div>
  );
}

/** The agent's name, live state and the three addresses apps and people use to reach it. */
export function AgentHeader({ agent: a }: { agent: Agent }) {
  return (
    <Card className="mb-5 gap-0 py-0">
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="relative grid size-12 shrink-0 place-items-center rounded-lg bg-brand/10 ring-1 ring-brand/25">
          <Bot className="size-6 text-brand" />
          <span className={cn("absolute -right-1 -bottom-1 size-3.5 rounded-full ring-2 ring-card", a.live ? "bg-success" : "bg-destructive")} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-2xl">
              {label(a.name)}<span className="text-muted-foreground">.{parentOf(a.name)}</span>
            </h1>
            <LiveBadge live={a.live} />
            <Verdict>Agent</Verdict>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">Identity, permissions and liveness live in ENS. Agentflare enforces them on every request.</p>
        </div>
      </div>
      <div className="grid divide-y border-t border-border-soft bg-muted/40 md:grid-cols-3 md:divide-x md:divide-y-0 [&>*]:border-border-soft">
        <Endpoint icon={Plug} title="MCP endpoint" value={a.mcp_url.replace(/^https:\/\//, "")} copy={a.mcp_url} />
        <Endpoint icon={AtSign} title="Email" value={a.email} copy={a.email} />
        <Endpoint icon={KeyRound} title="Agent key" value={short(a.agent_key)} copy={a.agent_key} />
      </div>
    </Card>
  );
}
