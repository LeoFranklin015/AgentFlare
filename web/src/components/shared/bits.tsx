"use client";
import { Check, Copy, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Cloudflare-style status text: a check and a green label, or a cross and a red one. */
export function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? Check : X;
  return <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap", ok ? "text-success" : "text-destructive")}><Icon className="size-3.5" />{children}</span>;
}

export const LiveBadge = ({ live }: { live: boolean }) => <Status ok={live}>{live ? "Live" : "Off"}</Status>;

/** Small square tag; `ok` colours it green or red, no `ok` keeps it neutral. */
export function Verdict({ ok, children }: { ok?: boolean; children: ReactNode }) {
  return (
    <span className={cn("inline-block rounded-[4px] border px-[7px] py-px text-xs font-semibold whitespace-nowrap",
      ok === undefined ? "border-border bg-muted text-muted-foreground" : ok ? "border-[#cfe6c4] bg-success-bg text-success" : "border-[#f5c6c0] bg-destructive-bg text-destructive")}>{children}</span>
  );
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
export function KeyValues({ rows, stacked }: { rows: [string, ReactNode, string?][]; stacked?: boolean }) {
  return (
    <dl className="text-sm">
      {rows.map(([k, v, copy]) => (
        <div key={k} className={cn("grid items-center gap-x-4 border-b", stacked ? "grid-cols-[1fr_auto] [&>dt]:col-span-2" : "grid-cols-[minmax(120px,180px)_1fr_auto]", " border-border-soft py-2.5 last:border-b-0")}>
          <dt className="text-[13px] text-muted-foreground">{k}</dt>
          <dd className="min-w-0 font-mono text-[12.5px] break-all">{v || "—"}</dd>
          <div className="w-7">{copy ? <CopyButton value={copy} /> : null}</div>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, hint, bad }: { label: string; value: ReactNode; hint?: string; bad?: boolean }) {
  return (
    <div className="rounded-lg border bg-card px-5 py-4">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 text-[26px] font-semibold tabular-nums", bad && "text-destructive")}>{value}</div>
      {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

/** Breadcrumb trail; the last item is the current page. */
export function Crumbs({ items }: { items: [string, string?][] }) {
  return (
    <nav className="mb-1.5 flex flex-wrap gap-1 text-[13px] text-muted-foreground">
      {items.map(([t, to], i) => (
        <span key={t + i} className="flex gap-1">{i ? <span>/</span> : null}{to ? <Link className="hover:text-primary" href={to}>{t}</Link> : <span>{t}</span>}</span>
      ))}
    </nav>
  );
}

export function PageHeader({ title, badges, description, actions, crumbs }: { title: string; badges?: ReactNode; description?: string; actions?: ReactNode; crumbs?: [string, string?][] }) {
  return (
    <div className="mb-5">
      {crumbs ? <Crumbs items={crumbs} /> : null}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight break-all">{title}</h1>
        {badges}
        <div className="min-w-2.5 flex-1" />
        {actions}
      </div>
      {description ? <p className="mt-1 text-muted-foreground">{description}</p> : null}
    </div>
  );
}

/** Underlined page tabs, the active one in blue. */
export function LineTabs({ tabs, active }: { tabs: [string, string, string][]; active: string }) {
  return (
    <div className="mt-1 mb-5 flex flex-wrap border-b">
      {tabs.map(([k, t, to]) => (
        <Link key={k} href={to} className={cn("-mb-px border-b-2 border-transparent px-3.5 py-2.5 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground", k === active && "border-primary font-semibold text-primary hover:text-primary")}>{t}</Link>
      ))}
    </div>
  );
}

export function Empty({ children, icon: Icon }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center gap-2.5 px-5 py-10 text-center text-sm text-muted-foreground">
      {Icon ? <div className="grid size-10 place-items-center rounded-full bg-muted"><Icon className="size-5 text-faint" /></div> : null}
      <div className="max-w-md">{children}</div>
    </div>
  );
}

/** Allowed (blue) and blocked (orange) requests per hour for the last 24 hours. */
export function HourlyChart({ hourly }: { hourly: { h: number; ok: number; refused: number }[] }) {
  const now = Math.floor(Date.now() / 3_600_000) * 3600;
  const hours = Array.from({ length: 24 }, (_, i) => {
    const h = now - (23 - i) * 3600, f = hourly.find((x) => x.h === h);
    return { h, ok: f?.ok ?? 0, refused: f?.refused ?? 0 };
  });
  const peak = Math.max(...hours.map((b) => b.ok + b.refused)), max = Math.max(1, peak);
  return (
    <div>
      <div className="relative flex h-44 items-end gap-1.5 border-b border-border-soft">
        {[0.5, 1].map((f) => <div key={f} className="absolute inset-x-0 border-t border-border-soft" style={{ bottom: `${f * 100}%` }} />)}
        {hours.map((b) => (
          <div key={b.h} className="relative flex h-full flex-1 flex-col justify-end" title={`${new Date(b.h * 1000).getHours()}:00 · ${b.ok} allowed, ${b.refused} blocked`}>
            <div className="bg-brand" style={{ height: `${(b.refused / max) * 100}%` }} />
            <div className="bg-primary" style={{ height: `${(b.ok / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex text-[10px] text-faint">{hours.map((b, i) => <span key={b.h} className="flex-1">{i % 6 === 0 ? `${new Date(b.h * 1000).getHours()}:00` : ""}</span>)}</div>
      <div className="mt-1.5 flex gap-4 text-[12.5px] text-muted-foreground">
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-[2px] bg-primary" />Allowed</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-[2px] bg-brand" />Blocked</span>
        <span>Peak {peak}/h</span>
      </div>
    </div>
  );
}
