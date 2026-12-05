"use client";
import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function LiveBadge({ live }: { live: boolean }) {
  return <Badge variant={live ? "default" : "destructive"} className={cn(live && "bg-emerald-600 hover:bg-emerald-600")}>{live ? "Live" : "Off"}</Badge>;
}

export function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  return <Badge variant="outline" className={ok ? "border-emerald-600/40 text-emerald-700" : "border-red-600/40 text-red-700"}>{children}</Badge>;
}

export function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="ghost" size="icon" className="size-7" title="Copy" onClick={() => { navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200); }}>
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

/** Key/value rows; `copy` adds a copy button for that value. */
export function KeyValues({ rows }: { rows: [string, ReactNode, string?][] }) {
  return (
    <dl className="grid grid-cols-[minmax(120px,180px)_1fr_auto] items-center gap-x-4 gap-y-2 text-sm">
      {rows.map(([k, v, copy]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-all font-mono text-xs">{v || "—"}</dd>
          <div className="w-7">{copy ? <CopyButton value={copy} /> : null}</div>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
        {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
      </CardContent>
    </Card>
  );
}

export function PageHeader({ title, badges, description, actions }: { title: string; badges?: ReactNode; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {badges}
        </div>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="px-4 py-10 text-center text-sm text-muted-foreground">{children}</div>;

/** Hourly allowed/refused bars for the last 24 hours. */
export function HourlyChart({ hourly }: { hourly: { h: number; ok: number; refused: number }[] }) {
  const max = Math.max(1, ...hourly.map((h) => h.ok + h.refused));
  return (
    <div className="flex h-32 items-end gap-1">
      {hourly.map((h) => (
        <div key={h.h} className="flex h-full flex-1 flex-col justify-end" title={`${new Date(h.h * 1000).getHours()}:00 · ${h.ok} allowed, ${h.refused} refused`}>
          <div className="rounded-t-sm bg-red-500/80" style={{ height: `${(h.refused / max) * 100}%` }} />
          <div className="bg-primary/80" style={{ height: `${(h.ok / max) * 100}%`, minHeight: h.ok ? 2 : 0 }} />
        </div>
      ))}
    </div>
  );
}
