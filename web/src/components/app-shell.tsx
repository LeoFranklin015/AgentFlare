"use client";
import { ArrowLeft, Bot, Globe, Home, LayoutDashboard, LineChart, LogOut, Mail, Plug, Plus, Settings, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
    <Link href={to} className={cn("flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground", active && "bg-accent font-medium text-foreground")}>
      <Icon className="size-4" />{children}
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
      <nav className="flex flex-col gap-1">
        <Link href="/" className="mb-2 flex items-center gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" />All names</Link>
        <div className="mb-2 flex items-center gap-2 px-2.5"><Globe className="size-4" /><span className="truncate font-medium">{current.zone}</span></div>
        {SECTIONS.filter(([s]) => s !== "settings" || z?.imported).map(([s, title, icon]) => (
          <NavLink key={s} to={href.zone(current.zone, s)} active={current.section === s} icon={icon}>{title}</NavLink>
        ))}
      </nav>
    );
  }
  return (
    <nav className="flex flex-col gap-1">
      <NavLink to={href.home()} active={path === "/"} icon={Home}>Home</NavLink>
      <NavLink to={href.agents()} active={path.startsWith("/agents")} icon={Bot}>Agents</NavLink>
      <div className="mt-4 px-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Names</div>
      {(zones ?? []).map((z) => <NavLink key={z.name} to={href.zone(z.name)} active={false} icon={Globe}>{z.name}</NavLink>)}
    </nav>
  );
}

/** Signed-in frame: top bar, sidebar and page. */
export function AppShell({ children }: { children: ReactNode }) {
  const { address, signOut } = useAuth();
  const [importing, setImporting] = useState(false);
  if (!address) return null;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
        <Link href="/" className="flex items-center gap-2 font-semibold"><Logo />Agentflare</Link>
        <span className="text-sm text-muted-foreground">{short(address)}&apos;s Account</span>
        <div className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => setImporting(true)}><Plus className="size-4" />Add name</Button>
        <Badge variant="secondary">Sepolia · ENSv2</Badge>
        <Button size="sm" variant="ghost" onClick={signOut}><LogOut className="size-4" />Log out</Button>
        <Avatar className="size-8"><AvatarFallback className="text-xs">{address.slice(2, 4).toUpperCase()}</AvatarFallback></Avatar>
      </header>
      <div className="mx-auto flex max-w-[1400px] gap-6 px-4">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-56 shrink-0 overflow-y-auto py-6 md:block"><Sidebar /></aside>
        <main className="min-w-0 flex-1 py-6">{children}</main>
      </div>
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
