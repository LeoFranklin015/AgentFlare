"use client";
import { ArrowLeft, Bot, Globe, Home, LayoutDashboard, LineChart, Mail, Plug, Plus, Settings, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { parentOf, short } from "@/lib/format";
import { href, type ZoneSection } from "@/lib/routes";
import { useZones } from "@/lib/zones";
import { cn } from "@/lib/utils";
import { ImportDialog } from "./import-dialog";
import { Logo } from "./logo";

const SECTIONS: [ZoneSection, string, typeof Home][] = [
  ["overview", "Overview", LayoutDashboard], ["agents", "Agents", Bot], ["email", "Email", Mail], ["apps", "Apps", Plug],
  ["security", "Security events", ShieldAlert], ["analytics", "Analytics", LineChart], ["settings", "Settings", Settings],
];

function NavLink({ to, active, icon: Icon, children }: { to: string; active: boolean; icon: typeof Home; children: ReactNode }) {
  return (
    <Link href={to} className={cn("my-px flex items-center gap-2.5 rounded-[4px] px-2.5 py-[7px] text-sm text-foreground hover:bg-muted", active && "bg-accent font-semibold text-accent-foreground hover:bg-accent")}>
      <Icon className={cn("size-4 shrink-0", active ? "text-accent-foreground" : "text-muted-foreground")} /><span className="truncate">{children}</span>
    </Link>
  );
}

/** The zone the current page belongs to: the zone page itself, or the parent of the agent page. */
function useCurrentZone() {
  const path = usePathname(), q = useSearchParams(), name = q.get("name") ?? "";
  if (path.startsWith("/zone")) return { zone: name, section: (path.startsWith("/zone/new") ? "agents" : q.get("s") ?? "overview") as ZoneSection };
  if (path.startsWith("/agent/")) return { zone: parentOf(name), section: "agents" as ZoneSection };
  return null;
}

function Sidebar() {
  const path = usePathname(), current = useCurrentZone(), { zones } = useZones();
  if (current) {
    const z = zones?.find((x) => x.name === current.zone);
    return (
      <nav>
        <Link href="/" className="flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] text-muted-foreground hover:text-primary"><ArrowLeft className="size-3.5" />Account home</Link>
        <div className="mb-2 border-b border-border-soft px-2.5 pt-2 pb-3">
          <b className="block text-[15px] break-all">{current.zone}</b>
          <span className="text-xs text-muted-foreground">ENSv2 · Sepolia</span>
        </div>
        {SECTIONS.filter(([s]) => s !== "settings" || z?.imported).map(([s, title, icon]) => (
          <NavLink key={s} to={href.zone(current.zone, s)} active={current.section === s} icon={icon}>{title}</NavLink>
        ))}
      </nav>
    );
  }
  return (
    <nav>
      <NavLink to={href.home()} active={path === "/"} icon={Home}>Account home</NavLink>
      <NavLink to={href.agents()} active={path.startsWith("/agents")} icon={Bot}>Agents</NavLink>
      <h6 className="mx-2.5 mt-3.5 mb-1 text-xs font-semibold text-faint">Names</h6>
      {(zones ?? []).flatMap((z) => z.imported ? [{ name: z.name, to: href.zone(z.name), icon: Globe }] : z.names.map((n) => ({ name: n.name, to: href.agent(n.name), icon: Bot })))
        .map((r) => <NavLink key={r.name} to={r.to} active={false} icon={r.icon}>{r.name}</NavLink>)}
    </nav>
  );
}

/** Signed-in frame in the Cloudflare dashboard layout: white top bar, white sidebar, grey page. */
export function AppShell({ children }: { children: ReactNode }) {
  const { address, signOut } = useAuth();
  const [importing, setImporting] = useState(false);
  if (!address) return null;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card px-4">
        <Link href="/" className="mr-2 flex items-center gap-2 text-[17px] font-bold tracking-tight text-foreground hover:no-underline"><Logo />Agentflare</Link>
        <Link href="/" className="rounded-[4px] px-2 py-1 text-sm text-foreground hover:bg-muted">{short(address)}&apos;s Account</Link>
        <div className="flex-1" />
        <button onClick={() => setImporting(true)} className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border bg-card px-3 text-sm hover:bg-muted"><Plus className="size-3.5" />Add</button>
        <span className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">Sepolia · ENSv2</span>
        <button onClick={signOut} className="rounded-[4px] px-2 py-1 text-sm hover:bg-muted">Log out</button>
        <div className="grid size-[30px] place-items-center rounded-full bg-gradient-to-br from-brand to-brand-light text-xs font-bold text-white">{address.slice(2, 4).toUpperCase()}</div>
      </header>
      <div className="grid min-h-[calc(100vh-3.5rem)] md:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] overflow-y-auto border-r bg-sidebar px-2 py-3 md:block"><Sidebar /></aside>
        <main className="min-w-0 max-w-[1280px] px-8 pt-6 pb-16">{children}</main>
      </div>
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
