import { Check, Mail, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { DEMO_AGENT, DEMO_EMAIL, DEMO_WALLET, usePrefersReducedMotion, useTick } from "@/lib/landing";
import { cn } from "@/lib/utils";

const LOOP = 130; // ticks of 100ms
const TYPE_TICKS = 1.5; // per character
const RESOLVED_AT = 36;
const FIRST_ROW_AT = 42;
const ROW_GAP = 12;
const FADE_AT = 112;
const CLEAR_AT = 118;
const STILL = 105; // a moment with every record shown, used for reduced motion
const APPS = [{ src: "openai", label: "ChatGPT" }, { src: "claude", label: "Claude" }, { src: "grok", label: "Grok" }];

type Row = { k: string; icon: LucideIcon | string; side?: "left" | "right" };
const ROWS: Row[] = [
  { k: "email", icon: Mail, side: "left" },
  { k: "wallet", icon: Wallet, side: "right" },
  { k: "mcp", icon: "openai", side: "left" },
  { k: "cap.usdc", icon: Wallet, side: "right" },
  { k: "status", icon: Check },
];
const rowAt = (i: number) => FIRST_ROW_AT + i * ROW_GAP;

function Logo({ src, size = 14, className }: { src: string; size?: number; className?: string }) {
  return <Image src={`/brands/${src}.svg`} alt="" aria-hidden width={size} height={size} className={className} />;
}

/** Types the agent's ENS name, resolves it, and opens its text records, each wired to what it powers. */
export function ResolveCard() {
  const still = usePrefersReducedMotion();
  const tick = useTick(100, still);
  const t = still ? STILL : tick % LOOP;
  const typed = t < CLEAR_AT ? Math.min(DEMO_AGENT.length, Math.floor(t / TYPE_TICKS)) : 0;
  const resolved = t >= RESOLVED_AT && t < FADE_AT + 2;
  const shown = (i: number) => t >= rowAt(i) && t < FADE_AT;
  const lit = t >= rowAt(2) + 3 ? Math.floor((t - rowAt(2) - 3) / 6) % APPS.length : -1;
  const values = [
    <span key="e" className="truncate">{DEMO_EMAIL}</span>,
    <span key="w" className="flex items-center gap-2">{DEMO_WALLET}<span className="rounded bg-white/10 px-1.5 py-0.5"><Logo src="jaw" size={28} className="h-2.5 w-auto" /></span></span>,
    <span key="a" className="flex items-center gap-1.5">{APPS.map((a, i) => <span key={a.src} className="flex items-center gap-1">{i > 0 && <span className="text-white/30">·</span>}<Logo src={a.src} size={11} /><span className="hidden sm:inline">{a.label.toLowerCase()}</span></span>)}</span>,
    <span key="c">5 / day</span>,
    <span key="s" className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-[#3ddc84] shadow-[0_0_6px_#3ddc84]" />active</span>,
  ];

  return (
    <div className="relative mx-auto mt-14 grid max-w-[1200px] grid-cols-[minmax(0,1fr)] text-left lg:grid-cols-[1fr_minmax(0,600px)_1fr]">
      <Side side="left" t={t} shown={shown} lit={lit} />

      <div className="rounded-xl bg-[#1b1b1b]/85 ring-1 ring-white/20 shadow-[0_24px_60px_-20px_rgba(0,0,0,.55)] backdrop-blur">
        <div className="flex h-14 items-center gap-3 border-b border-white/10 px-4">
          <Logo src="ens" size={16} />
          <span className="min-w-0 flex-1 truncate font-mono text-[15px] text-white">
            {DEMO_AGENT.slice(0, typed)}
            {!resolved && <span className="ml-px inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-white motion-reduce:animate-none" />}
          </span>
          <span className={cn("flex items-center gap-1.5 rounded-full border border-[#3ddc84]/40 bg-[#3ddc84]/10 px-2 py-0.5 font-mono text-[11px] text-[#7dffb0] transition-[opacity,transform] duration-300 motion-reduce:transition-none", resolved ? "scale-100 opacity-100" : "scale-90 opacity-0")}>
            <Check className="size-3" strokeWidth={3} />resolved
          </span>
        </div>
        <div className="pb-2">
          {ROWS.map((r, i) => (
            <div key={r.k} className={cn("flex h-11 items-center gap-2 px-3 font-mono md:gap-3 md:px-4 text-[12.5px] transition-[opacity,transform] duration-700 motion-reduce:transition-none", shown(i) ? "translate-y-0 opacity-100" : "-translate-y-1.5 opacity-0")}>
              <span className="grid size-5 shrink-0 place-items-center text-[#ff7a3d] lg:hidden">{typeof r.icon === "string" ? <Logo src={r.icon} size={12} /> : <r.icon className="size-3.5" />}</span>
              <span className="w-16 shrink-0 text-white/45 md:w-20">{r.k}</span>
              <span className="ml-auto flex min-w-0 justify-end text-white">{values[i]}</span>
            </div>
          ))}
        </div>
      </div>

      <Side side="right" t={t} shown={shown} lit={lit} />
    </div>
  );
}

/** The icons beside the card, each joined to its record by a dashed line drawn as the record appears. */
function Side({ side, t, shown, lit }: { side: "left" | "right"; t: number; shown: (i: number) => boolean; lit: number }) {
  return (
    <div className="hidden pt-14 lg:block">
      {ROWS.map((r, i) => {
        const on = r.side === side && shown(i);
        return (
          <div key={r.k} className={cn("flex h-11 items-center", side === "left" ? "flex-row" : "flex-row-reverse")}>
            {r.side === side && (
              <>
                <span className={cn("flex shrink-0 items-center gap-2 transition-opacity duration-700 motion-reduce:transition-none", side === "left" ? "flex-row" : "flex-row-reverse", on ? "opacity-100" : "opacity-0")}>
                  <Widget k={r.k} t={t} lit={lit} side={side} />
                </span>
                <span className={cn("mx-2 h-px flex-1 border-t border-dashed border-[#ffd27a]/80 transition-transform duration-700 motion-reduce:transition-none", side === "left" ? "origin-right" : "origin-left", on ? "scale-x-100" : "scale-x-0")} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Caption({ title, side, children }: { title: string; side: "left" | "right"; children?: React.ReactNode }) {
  return (
    <span className={cn("flex w-32 shrink-0 flex-col", side === "left" ? "items-end text-right" : "items-start")}>
      <b className="text-[13px] font-semibold text-white">{title}</b>
      {children}
    </span>
  );
}

function Tile({ active, children }: { active?: boolean; children: React.ReactNode }) {
  return <span className={cn("grid size-9 place-items-center rounded-xl bg-[#1b1b1b]/90 ring-1 transition-shadow duration-300", active ? "ring-[#ffd27a] shadow-[0_0_0_3px_rgba(255,210,122,.25)]" : "ring-white/20")}>{children}</span>;
}

function Widget({ k, t, lit, side }: { k: string; t: number; lit: number; side: "left" | "right" }) {
  const chip = "rounded-full bg-[#1b1b1b]/90 px-2 py-0.5 font-mono text-[10.5px] text-white ring-1 ring-white/20 transition-[opacity,transform] duration-300 motion-reduce:transition-none";
  if (k === "email") {
    const code = t >= rowAt(0) + 6 && t < FADE_AT;
    return (
      <>
        <Caption title="Inbox" side={side}><span className={cn(chip, "mt-0.5", code ? "scale-100 opacity-100" : "scale-75 opacity-0")}>code 482913</span></Caption>
        <Tile active={code}><Mail className="size-4 text-white" /></Tile>
      </>
    );
  }
  if (k === "wallet") {
    const pulse = t >= rowAt(1) + 3 && t < FADE_AT;
    return (
      <>
        <Caption title="Wallet" side={side}><span className="font-mono text-[10.5px] text-white/75">JAW smart account</span></Caption>
        <span className="relative">
          <Tile><Wallet className="size-4 text-white" /></Tile>
          <span className={cn("absolute -top-1 -right-1 size-3 rounded-full bg-[#ffd27a] transition-opacity duration-300", pulse ? "opacity-100" : "opacity-0")}>
            <span className="absolute inset-0 animate-ping rounded-full bg-[#ffd27a] motion-reduce:animate-none" />
          </span>
        </span>
      </>
    );
  }
  if (k === "mcp") {
    return (
      <>
        <Caption title="MCP" side={side}><span className="font-mono text-[10.5px] text-white/75">{lit >= 0 ? `${APPS[lit].label} signed in` : "app logins"}</span></Caption>
        <span className="flex gap-1.5">{APPS.map((a) => <Tile key={a.src} active={APPS[lit]?.src === a.src}><Logo src={a.src} size={15} /></Tile>)}</span>
      </>
    );
  }
  const filled = t >= rowAt(3) + 4 && t < FADE_AT;
  return (
    <>
      <Caption title="Caps" side={side} />
      <span className="w-28 rounded-xl bg-[#1b1b1b]/90 px-2.5 py-1.5 ring-1 ring-white/20">
        <span className="block font-mono text-[10.5px] text-white">{filled ? "0.99" : "0.00"} / 5 USDC</span>
        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/15">
          <span className={cn("block h-full w-full origin-left rounded-full bg-[#ffd27a] transition-transform duration-1000 motion-reduce:transition-none", filled ? "scale-x-[.198]" : "scale-x-0")} />
        </span>
      </span>
    </>
  );
}
