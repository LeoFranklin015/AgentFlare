import { Check, Mail, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { DEMO_AGENT, DEMO_EMAIL, DEMO_WALLET, usePrefersReducedMotion, useTick } from "@/lib/landing";
import { cn } from "@/lib/utils";

const LOOP = 116; // ticks of 100ms
const TYPE_TICKS = 0.5; // per character
const RESOLVED_AT = 14;
const FIRST_ROW_AT = 20;
const ROW_GAP = 10;
const MCP_AT = 64;
const CAP_AT = 72;
const FADE_AT = 100;
const CLEAR_AT = 106;
const STILL = 95; // a moment with everything shown, used for reduced motion
const APPS = [{ src: "openai", label: "ChatGPT" }, { src: "claude", label: "Claude" }, { src: "grok", label: "Grok" }];

const ROWS: { k: string; icon: LucideIcon | string }[] = [
  { k: "email", icon: Mail },
  { k: "wallet", icon: Wallet },
  { k: "mcp", icon: "openai" },
  { k: "cap.usdc", icon: Wallet },
  { k: "status", icon: Check },
];
const rowAt = (i: number) => FIRST_ROW_AT + i * ROW_GAP;
const fade = "transition-[opacity,transform] duration-700 motion-reduce:transition-none";
const pill = "rounded-full bg-[#1b1b1b]/90 px-2.5 py-1 font-mono text-[11.5px] text-white ring-1 ring-white/20";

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
  const live = (at: number) => t >= at && t < FADE_AT;
  const shown = (i: number) => live(rowAt(i));
  const lit = live(MCP_AT) ? Math.floor((t - MCP_AT) / 6) % APPS.length : -1;
  const values = [
    <span key="e" className="truncate">{DEMO_EMAIL}</span>,
    <span key="w" className="flex items-center gap-2">{DEMO_WALLET}<span className="rounded bg-white/10 px-1.5 py-0.5"><Logo src="jaw" size={28} className="h-2.5 w-auto" /></span></span>,
    <span key="a" className="flex items-center gap-1.5">{APPS.map((a, i) => <span key={a.src} className="flex items-center gap-1">{i > 0 && <span className="text-white/30">·</span>}<Logo src={a.src} size={11} /><span className="hidden sm:inline">{a.label.toLowerCase()}</span></span>)}</span>,
    <span key="c">5 / day</span>,
    <span key="s" className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-[#3ddc84] shadow-[0_0_6px_#3ddc84]" />active</span>,
  ];

  return (
    <div className="relative mx-auto mt-14 min-h-[292px] max-w-[1200px] text-left lg:min-h-[420px]">
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[1fr_minmax(0,600px)_1fr]">
        <div className="hidden pt-14 lg:block">
          <Wire side="left" on={shown(0)}>
            <Caption title="Inbox" side="left"><span className={cn(pill, fade, live(rowAt(0) + 6) ? "scale-100 opacity-100" : "scale-75 opacity-0")}>code 482913</span></Caption>
            <Tile active={live(rowAt(0) + 6)}><Mail className="size-4 text-white" /></Tile>
          </Wire>
        </div>

        <div className="rounded-xl bg-[#1b1b1b]/85 ring-1 ring-white/20 shadow-[0_24px_60px_-20px_rgba(0,0,0,.55)] backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4">
            <Logo src="ens" size={16} />
            <span className="min-w-0 flex-1 truncate font-mono text-[15px] text-white">
              {DEMO_AGENT.slice(0, typed)}
              {!resolved && <span className="ml-px inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-white motion-reduce:animate-none" />}
            </span>
            <span className={cn("flex items-center gap-1.5 rounded-full border border-[#3ddc84]/40 bg-[#3ddc84]/10 px-2 py-0.5 font-mono text-[11px] text-[#7dffb0]", fade, resolved ? "scale-100 opacity-100" : "scale-90 opacity-0")}>
              <Check className="size-3" strokeWidth={3} />resolved
            </span>
          </div>
          {ROWS.map((r, i) => (
            <div key={r.k} className={cn("grid transition-[grid-template-rows] duration-500 motion-reduce:transition-none", shown(i) ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
              <div className="min-h-0 overflow-hidden">
                <div className={cn("flex h-11 items-center gap-2 border-t border-white/10 px-3 font-mono text-[12.5px] md:gap-3 md:px-4", fade, shown(i) ? "translate-y-0 opacity-100" : "-translate-y-1.5 opacity-0")}>
                  <span className="grid size-5 shrink-0 place-items-center text-[#ff7a3d] lg:hidden">{typeof r.icon === "string" ? <Logo src={r.icon} size={12} /> : <r.icon className="size-3.5" />}</span>
                  <span className="w-16 shrink-0 text-white/45 md:w-20">{r.k}</span>
                  <span className="ml-auto flex min-w-0 justify-end text-white">{values[i]}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden pt-[100px] lg:block">
          <Wire side="right" on={shown(1)}>
            <Caption title="Wallet" side="right"><span className={pill}>JAW smart account</span></Caption>
            <span className="relative">
              <Tile><Wallet className="size-4 text-white" /></Tile>
              <span className={cn("absolute -top-1 -right-1 size-3 rounded-full bg-[#ffd27a] transition-opacity duration-300", live(rowAt(1) + 3) ? "opacity-100" : "opacity-0")}>
                <span className="absolute inset-0 animate-ping rounded-full bg-[#ffd27a] motion-reduce:animate-none" />
              </span>
            </span>
          </Wire>
        </div>
      </div>

      <div className="hidden justify-center gap-16 lg:flex">
        <Drop on={live(MCP_AT)}>
          <span className="flex gap-1.5">{APPS.map((a, i) => <Tile key={a.src} active={lit === i}><Logo src={a.src} size={15} /></Tile>)}</span>
          <Caption title="MCP" side="right"><span className={pill}>{lit >= 0 ? APPS[lit].label : "Apps"} signed in</span></Caption>
        </Drop>
        <Drop on={live(CAP_AT)}>
          <span className="w-32 rounded-xl bg-[#1b1b1b]/90 px-3 py-2 ring-1 ring-white/20">
            <span className="block font-mono text-[11.5px] text-white">{live(CAP_AT + 4) ? "0.99" : "0.00"} / 5 USDC</span>
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/15">
              <span className={cn("block h-full w-full origin-left rounded-full bg-[#ffd27a] transition-transform duration-1000 motion-reduce:transition-none", live(CAP_AT + 4) ? "scale-x-[.198]" : "scale-x-0")} />
            </span>
          </span>
          <Caption title="Caps" side="right"><span className={pill}>per day, on-chain</span></Caption>
        </Drop>
      </div>
    </div>
  );
}

/** A side item joined to its record by a dashed line that draws as the record appears. */
function Wire({ side, on, children }: { side: "left" | "right"; on: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("flex h-11 items-center", side === "right" && "flex-row-reverse")}>
      <span className={cn("flex shrink-0 items-center gap-2.5", side === "right" && "flex-row-reverse", fade, on ? "opacity-100" : "opacity-0")}>{children}</span>
      <span className={cn("mx-2 h-px flex-1 border-t border-dashed border-[#ffd27a]/80 transition-transform duration-700 motion-reduce:transition-none", side === "left" ? "origin-right" : "origin-left", on ? "scale-x-100" : "scale-x-0")} />
    </div>
  );
}

/** An item below the card, hung from it by a short dashed line. */
function Drop({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center">
      <span className={cn("h-7 w-px origin-top border-l border-dashed border-[#ffd27a]/80 transition-transform duration-700 motion-reduce:transition-none", on ? "scale-y-100" : "scale-y-0")} />
      <span className={cn("mt-1 flex items-center gap-2.5", fade, on ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0")}>{children}</span>
    </div>
  );
}

function Caption({ title, side, children }: { title: string; side: "left" | "right"; children?: React.ReactNode }) {
  return (
    <span className={cn("flex w-40 shrink-0 flex-col gap-1", side === "left" ? "items-end" : "items-start")}>
      <b className="text-[15px] font-semibold text-white">{title}</b>
      {children}
    </span>
  );
}

function Tile({ active, children }: { active?: boolean; children: React.ReactNode }) {
  return <span className={cn("grid size-9 place-items-center rounded-xl bg-[#1b1b1b]/90 ring-1 transition-shadow duration-300", active ? "ring-[#ffd27a] shadow-[0_0_0_3px_rgba(255,210,122,.25)]" : "ring-white/20")}>{children}</span>;
}
