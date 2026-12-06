"use client";
import { ArrowLeft, Bot, Check, ChevronDown, Copy, Globe, LogOut, Home, Inbox, LayoutDashboard, LineChart, Mail, Menu, Plug, Plus, Search, Settings, ShieldAlert, Wallet, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { parentOf, short } from "@/lib/format";
import { href, type AgentTab, type ZoneSection } from "@/lib/routes";
import { useZones } from "@/lib/zones";
import { cn } from "@/lib/utils";
import { ImportDialog } from "./import-dialog";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Logo } from "./logo";

const SECTIONS: [ZoneSection, string, typeof Home][] = [
  ["overview", "Overview", LayoutDashboard], ["agents", "Agents", Bot], ["email", "Email", Mail], ["apps", "Apps", Plug],
  ["security", "Security events", ShieldAlert], ["analytics", "Analytics", LineChart], ["settings", "Settings", Settings],
];
const AGENT_TABS: [AgentTab, string, typeof Home][] = [
  ["overview", "Overview", LayoutDashboard], ["apps", "Apps", Plug], ["inbox", "Inbox", Inbox], ["wallet", "Wallet", Wallet], ["events", "Security events", ShieldAlert],
];

function SidebarHeader({ name, sub }: { name: string; sub: string }) {
  return (
    <>
      <Link href="/" className="flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] text-muted-foreground hover:text-primary"><ArrowLeft className="size-3.5" />Account home</Link>
      <div className="mb-2 border-b border-border-soft px-2.5 pt-2 pb-3">
        <b className="block text-[15px] break-all">{name}</b>
        <span className="text-xs text-muted-foreground">{sub}</span>
      </div>
    </>
  );
}

function NavLink({ to, active, icon: Icon, tag, children }: { to: string; active: boolean; icon: typeof Home; tag?: string; children: ReactNode }) {
  return (
    <Link href={to} className={cn("my-px flex items-center gap-2.5 rounded-[4px] px-2.5 py-[7px] text-sm text-foreground hover:bg-muted", active && "bg-accent font-semibold text-accent-foreground hover:bg-accent")}>
      <Icon className={cn("size-4 shrink-0", active ? "text-accent-foreground" : "text-muted-foreground")} /><span className="flex-1 truncate">{children}</span>
      {tag ? <span className="rounded-[3px] bg-muted px-1.5 py-px text-[10.5px] font-semibold text-muted-foreground">{tag}</span> : null}
    </Link>
  );
}

function NavGroup({ title, to, count, children }: { title: string; to?: string; count?: number; children: ReactNode }) {
  return (
    <div className="mt-4">
      <div className="mx-2.5 mb-1 flex items-center justify-between text-[11px] font-semibold tracking-wider text-faint uppercase">
        {to ? <Link href={to} className="hover:text-primary">{title}</Link> : <span>{title}</span>}
        {count !== undefined ? <span className="tabular-nums">{count}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** The zone the current page belongs to: the zone page itself, or the parent of the agent page. */
function useCurrentZone() {
  const path = usePathname(), q = useSearchParams(), name = q.get("name") ?? "";
  if (path.startsWith("/zone")) return { zone: name, section: (path.startsWith("/zone/new") ? "agents" : q.get("s") ?? "overview") as ZoneSection };
  if (path.startsWith("/agent/")) return { zone: parentOf(name), section: "agents" as ZoneSection, agent: name, tab: (q.get("tab") ?? "overview") as AgentTab };
  return null;
}

function Sidebar() {
  const path = usePathname(), current = useCurrentZone(), { zones } = useZones();
  if (current) {
    const z = zones?.find((x) => x.name === current.zone);
    // An agent under a parent the owner does not hold (a free name) gets its own menu instead of the parent's.
    if (current.agent && zones && !z?.imported) {
      const agent = current.agent;
      return (
        <nav>
          <SidebarHeader name={agent} sub={`Agent · ${current.zone}`} />
          {AGENT_TABS.map(([t, title, icon]) => <NavLink key={t} to={href.agent(agent, t)} active={current.tab === t} icon={icon}>{title}</NavLink>)}
        </nav>
      );
    }
    return (
      <nav>
        <SidebarHeader name={current.zone} sub={z?.shared && !z.imported ? "View only (demo)" : "ENSv2 · Sepolia"} />
        {SECTIONS.filter(([s]) => s !== "settings" || z?.imported).map(([s, title, icon]) => (
          <NavLink key={s} to={href.zone(current.zone, s)} active={current.section === s} icon={icon}>{title}</NavLink>
        ))}
      </nav>
    );
  }
  const domains = (zones ?? []).filter((z) => z.imported || z.shared), agents = (zones ?? []).flatMap((z) => z.names);
  return (
    <nav>
      <NavLink to={href.home()} active={path === "/"} icon={Home}>Account home</NavLink>
      <NavGroup title="Domains" count={domains.length}>
        {domains.map((z) => <NavLink key={z.name} to={href.zone(z.name)} active={false} icon={Globe} tag={z.shared && !z.imported ? "Demo" : undefined}>{z.name}</NavLink>)}
      </NavGroup>
      <NavGroup title="Agents" to={href.agents()} count={agents.length}>
        {agents.length ? agents.map((n) => <NavLink key={n.name} to={href.agent(n.name)} active={false} icon={Bot}>{n.name}</NavLink>)
          : <p className="px-2.5 py-1 text-xs text-muted-foreground">No agents yet.</p>}
      </NavGroup>
    </nav>
  );
}

/** "Go to…" box: jumps to any name or agent the owner has. */
function GoTo() {
  const router = useRouter(), { zones } = useZones();
  const [q, setQ] = useState(""), [open, setOpen] = useState(false);
  const targets = (zones ?? []).flatMap((z) => [
    ...(z.imported || z.shared ? [{ name: z.name, to: href.zone(z.name), kind: "Domain" }] : []),
    ...z.names.map((n) => ({ name: n.name, to: href.agent(n.name), kind: "Agent" })),
  ]);
  const hits = targets.filter((t) => t.name.includes(q.trim().toLowerCase())).slice(0, 6);
  const go = (to: string) => { setQ(""); setOpen(false); router.push(to); };
  return (
    <form className="relative hidden w-72 lg:block" onSubmit={(e) => { e.preventDefault(); if (hits[0]) go(hits[0].to); }}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Go to…" aria-label="Go to a name or agent" className="h-8 w-full rounded-[4px] border bg-muted pr-2 pl-8 text-sm outline-none focus:border-ring focus:bg-card" />
      {open && q && (
        <div className="absolute inset-x-0 top-9 z-30 overflow-hidden rounded-md border bg-card shadow-lg">
          {hits.length ? hits.map((t) => (
            <button type="button" key={t.to} onMouseDown={() => go(t.to)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent">
              <span className="truncate">{t.name}</span><span className="text-xs text-faint">{t.kind}</span>
            </button>
          )) : <div className="px-3 py-2 text-sm text-muted-foreground">No matches</div>}
        </div>
      )}
    </form>
  );
}

/** The signed-in owner: their JAW account, its network, copy and log out. */
function AccountMenu({ address, onSignOut }: { address: string; onSignOut: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex h-8 items-center gap-2 rounded-md border px-2.5 text-sm whitespace-nowrap hover:bg-muted">
          <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
          <span className="font-mono text-[13px]">{short(address)}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-xs text-muted-foreground">Passkey account</span>
          <span className="block break-all font-mono text-xs">{address}</span>
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={(e) => { e.preventDefault(); copy(); }}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy address"}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="flex items-center gap-2 text-xs font-normal text-muted-foreground"><Globe className="size-3.5" />Sepolia testnet · ENSv2</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut}><LogOut />Log out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Signed-in frame in the Cloudflare dashboard layout: white top bar, white sidebar, grey page. */
export function AppShell({ children }: { children: ReactNode }) {
  const { address, signOut } = useAuth();
  const [importing, setImporting] = useState(false), [menu, setMenu] = useState(false);
  if (!address) return null;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-card px-3 sm:gap-3 sm:px-4">
        <Button size="icon" variant="ghost" className="size-8 md:hidden" aria-label="Menu" onClick={() => setMenu(!menu)}>{menu ? <X className="size-4" /> : <Menu className="size-4" />}</Button>
        <Link href="/" className="mr-2 flex items-center gap-2 text-[17px] font-bold tracking-tight text-foreground hover:no-underline"><Logo /><span className="hidden sm:inline">Agentflare</span></Link>
        <div className="flex-1" />
        <GoTo />
        <Button size="sm" className="h-8 px-3" onClick={() => setImporting(true)}><Plus className="size-3.5" />Add</Button>
        <AccountMenu address={address} onSignOut={signOut} />
      </header>
      <div className="grid min-h-[calc(100vh-3.5rem)] md:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] overflow-y-auto border-r bg-sidebar px-2 py-3 md:block"><Sidebar /></aside>
        {menu ? (
          <div className="fixed inset-0 top-14 z-30 bg-black/30 md:hidden" onClick={() => setMenu(false)}>
            <aside className="h-full w-72 overflow-y-auto border-r bg-sidebar px-2 py-3" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) e.stopPropagation(); }}><Sidebar /></aside>
          </div>
        ) : null}
        <main className="min-w-0 max-w-[1280px] px-4 pt-5 pb-16 sm:px-8 sm:pt-6">{children}</main>
      </div>
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
