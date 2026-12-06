"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Check, FileCode2, Fingerprint, KeyRound, Loader2, Mail, Plug, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { RUN_STEPS, RunDemo } from "./run-demo";

const DOTS = "radial-gradient(rgba(255,255,255,.22) 1px, transparent 1.2px)";
const AGENT = "shopper.agentflare.eth";
const AI_APPS = [{ src: "openai", label: "ChatGPT", sub: "chatgpt" }, { src: "claude", label: "Claude", sub: "claude" }, { src: "grok", label: "Grok", sub: "grok" }];
const BRANDS: { src: string; label?: string; w?: number }[] = [
  { src: "ens", label: "ENS" },
  { src: "jaw", w: 74 },
  { src: "openai", label: "ChatGPT" },
  { src: "claude", label: "Claude" },
  { src: "grok", label: "Grok" },
  { src: "modelcontextprotocol", label: "MCP" },
  { src: "ethereum", label: "Ethereum" },
  { src: "resend", label: "Resend" },
];

/** Advances a counter every `ms` milliseconds; drives the page's looping animations. */
function useTick(ms: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
  return tick;
}

function Brand({ src, size = 16, className }: { src: string; size?: number; className?: string }) {
  return <Image src={`/brands/${src}.svg`} alt="" aria-hidden width={size} height={size} className={className} />;
}

/** Landing page for signed-out visitors: the pitch, a live request trace, what an agent's ENS name holds, and passkey sign-in. */
export function Login() {
  const { signIn, signingIn } = useAuth();
  const cta = signingIn ? "Waiting for JAW…" : "Create your agent";
  return (
    <div className="min-h-screen bg-[#111] text-[#f2efe9]">
      <header className="flex h-16 items-center justify-between border-b border-dashed border-white/10 px-5 md:px-8">
        <span className="flex items-center gap-2.5">
          <Image src="/logo-mark.png" alt="" aria-hidden width={48} height={26} priority />
          <b className="text-[15px] font-bold tracking-[0.18em]">AGENTFLARE</b>
        </span>
        <nav className="hidden items-center gap-7 text-sm text-white/80 md:flex">
          <a href="#demo" className="hover:text-white">Demo</a>
          <a href="#trace" className="hover:text-white">How it works</a>
          <a href="#control" className="hover:text-white">Owner control</a>
        </nav>
        <button type="button" onClick={signIn} disabled={signingIn} className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-70">Log in</button>
      </header>

      <section className="p-2 md:p-3">
        <div className="relative overflow-hidden rounded-2xl bg-[#ff5f1f] px-5 pt-24 pb-14 text-center md:px-6 md:pt-32 md:pb-20">
          <div className="pointer-events-none absolute inset-0 [background-size:7px_7px] opacity-60" style={{ backgroundImage: DOTS }} />
          <div className="pointer-events-none absolute inset-x-0 -bottom-40 mx-auto h-80 w-[70%] rounded-[50%] bg-[radial-gradient(closest-side,#fff7d6,#ffd27a_35%,rgba(255,150,60,.55)_65%,transparent)] blur-xl" />
          <div className="relative mx-auto max-w-4xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-white">
              <Brand src="ens" size={12} />Built on ENS
            </span>
            <h1 className="mt-6 text-[44px] leading-[1.05] font-medium tracking-[-0.02em] text-white text-balance md:text-[76px]">The network layer<br className="hidden md:block" /><span className="text-white/70"> for agents</span></h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/90">One ENS name gives your agent an identity, an inbox, app logins and a wallet with limits. You can turn any of it off on-chain.</p>
            <button type="button" onClick={signIn} disabled={signingIn} className="mt-9 inline-flex items-center gap-2 rounded-full bg-[#fffaf2] px-7 py-3.5 text-[15px] font-medium text-[#1b1b1b] shadow-[0_10px_30px_-10px_rgba(0,0,0,.45)] transition hover:-translate-y-0.5 disabled:opacity-70">
              <Fingerprint className="size-4" />{cta}
            </button>
            <p className="mt-4 text-xs text-white/75">No extension, no seed phrase. Your passkey is a JAW smart account.</p>
          </div>
          <Brands />
        </div>
      </section>

      <section id="demo" className="relative mx-auto max-w-[1320px] border-x border-dashed border-white/10 px-5 pt-20 pb-6 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">Send a link. It does the rest.</h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-white/65">The agent signs in with its own email, reads the code from its own inbox and pays from its own wallet, inside the cap you set.</p>
        <DemoRun />
      </section>

      <section id="trace" className="relative mx-auto max-w-[1320px] border-x border-dashed border-white/10 px-5 py-20 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">Every call checks the name first.</h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-white/65">Apps hold a scoped token, never the agent. Before any tool runs, the Agentflare edge reads the agent&apos;s ENS records, so a change on-chain applies to the very next call.</p>
        <Flow />
      </section>

      <section id="control" className="mx-auto grid max-w-[1320px] border-x border-t border-dashed border-white/10 md:grid-cols-3">
        <Feature icon={KeyRound} title="You hold the name" text="The agent's name, roles and liveness sit under your passkey. Pause it or drop an app with one ENS update." />
        <Feature icon={Plug} title="Apps are subnames" text="ChatGPT, Claude or Grok connect over OAuth and MCP. Each one gets its own subname, scopes and session key." />
        <Feature icon={ShieldCheck} title="Money with limits" text="Payments come from your JAW account through a daily ETH or USDC cap per app, enforced on-chain, with no popup." />
      </section>

      <section className="mx-auto max-w-[1320px] border-x border-t border-dashed border-white/10 p-2 md:p-3">
        <div className="relative overflow-hidden rounded-2xl bg-[#ff5f1f] px-6 py-20 text-center">
          <div className="pointer-events-none absolute inset-0 [background-size:7px_7px] opacity-60" style={{ backgroundImage: DOTS }} />
          <div className="relative">
            <h2 className="text-4xl font-medium tracking-tight text-white md:text-6xl">Give your agent a name<span className="text-white/70">, and let it work.</span></h2>
            <p className="mx-auto mt-5 max-w-xl text-white/90">Takes a minute with a passkey. You keep the name, the keys and the off switch.</p>
            <button type="button" onClick={signIn} disabled={signingIn} className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#fffaf2] px-7 py-3.5 text-[15px] font-medium text-[#1b1b1b] shadow-[0_10px_30px_-10px_rgba(0,0,0,.45)] transition hover:-translate-y-0.5 disabled:opacity-70">
              <Fingerprint className="size-4" />{cta}
            </button>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-[1320px] flex-col items-center justify-between gap-4 border-x border-t border-dashed border-white/10 px-8 py-10 text-sm text-white/55 md:flex-row">
        <span className="flex items-center gap-2"><Image src="/logo-mark.png" alt="" aria-hidden width={30} height={16} />Agentflare · Sepolia testnet · ENSv2</span>
        <button type="button" onClick={signIn} disabled={signingIn} className="inline-flex items-center gap-1.5 text-white hover:text-brand">Open the console<ArrowRight className="size-4" /></button>
      </footer>
    </div>
  );
}

/** The demo run, with the capability cards below lighting up as the agent uses each one. */
function DemoRun() {
  const step = useTick(1000) % RUN_STEPS;
  const active = step < 3 ? 2 : step < 5 ? 0 : step < 9 ? 1 : step === 10 || step === 11 ? 3 : -1;
  const paid = step >= 11;
  return (
    <>
      <RunDemo step={step} />
      <div className="relative mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-3 text-left sm:grid-cols-2 lg:grid-cols-4">
        <Capability title="Identity" icon={<Brand src="ens" />} active={active === 0} foot="ENSv2 · Sepolia"><span className="truncate">{AGENT}</span></Capability>
        <Capability title="Inbox" icon={<Mail className="size-4" />} active={active === 1} foot={step >= 12 ? "Order #1007 confirmed" : step >= 7 ? "code 482913 · from shopify" : "waiting for mail"}>
          <span className="truncate">shopper.agentflare@agents…</span>
        </Capability>
        <Capability title="App logins" icon={<Plug className="size-4" />} active={active === 2} foot="OAuth + MCP · own subnames">
          <span className="flex -space-x-1.5">{AI_APPS.map((a) => <span key={a.src} className="grid size-6 place-items-center rounded-full bg-[#1b1b1b] ring-2 ring-[#3a1a0c]"><Brand src={a.src} size={12} /></span>)}</span>
          <span className="ml-2">3 connected</span>
        </Capability>
        <Capability title="Wallet" icon={<Brand src="jaw" size={30} className="h-3 w-auto" />} active={active === 3} foot={<span className="block h-1 overflow-hidden rounded-full bg-white/15"><span className="block h-full rounded-full bg-[#ffd27a] transition-all duration-700" style={{ width: paid ? "99.8%" : "0%" }} /></span>}>
          {paid ? "4.99" : "0.00"} / 5 USDC
        </Capability>
      </div>
    </>
  );
}

function Capability({ title, icon, active, foot, children }: { title: string; icon: React.ReactNode; active: boolean; foot: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-xl bg-[#1b1b1b]/85 p-4 ring-1 backdrop-blur transition-all duration-300", active ? "-translate-y-1 ring-[#ffd27a] shadow-[0_0_0_4px_rgba(255,210,122,.25),0_16px_34px_-12px_rgba(0,0,0,.6)]" : "ring-white/20 shadow-[0_12px_30px_-12px_rgba(0,0,0,.5)]")}>
      <div className="flex items-center gap-2 text-[13px] text-white/70">
        <span className="text-[#ff7a3d]">{icon}</span>{title}
        <span className="ml-auto flex h-4 w-7 items-center rounded-full bg-[#3ddc84] p-0.5" title="On · set on-chain"><span className="size-3 translate-x-3 rounded-full bg-white" /></span>
      </div>
      <div className="mt-3 flex h-6 items-center font-mono text-[12px] text-white">{children}</div>
      <div className="mt-2 min-h-4 font-mono text-[11px] text-white/45">{foot}</div>
    </div>
  );
}

/** Row of what Agentflare is built on and works with. */
function Brands() {
  const row = BRANDS.map((b) => (
    <span key={b.src} className="flex shrink-0 items-center gap-2 text-[15px] font-medium text-white">
      <Image src={`/brands/${b.src}.svg`} alt={b.label ?? b.src} width={b.w ?? 20} height={20} className="h-5 w-auto" />{b.label}
    </span>
  ));
  return (
    <div className="relative mx-auto mt-16 max-w-4xl">
      <p className="text-xs font-medium tracking-[0.16em] text-white/75 uppercase">Built on ENS and JAW · works with your AI</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-5">{row}</div>
    </div>
  );
}

const AIS = [...AI_APPS.slice(0, 2), { src: "googlegemini", label: "Gemini", sub: "gemini" }, AI_APPS[2]];
const DESTS: { label: string; src?: string; icon?: LucideIcon; steps: [string, string, string] }[] = [
  { label: "Identity", src: "ens", steps: ["status active", "identity_whoami", "shopper.agentflare@agents.leofranklin.me"] },
  { label: "Inbox", icon: Mail, steps: ["scope inbox:read", "inbox_wait_for_otp", "code 482913"] },
  { label: "Wallet", icon: Wallet, steps: ["cap 4.99 of 5 USDC", "wallet_send 4.99 USDC", "Paid · 0x5f3c…"] },
  { label: "Contract calls", icon: FileCode2, steps: ["allowed call deposit()", "wallet_call deposit()", "Confirmed on Sepolia"] },
];

type Pt = { x: number; y: number };
type Layout = { w: number; h: number; tile: number; card: { x: number; y: number; w: number }; src: (i: number) => Pt; dst: (i: number) => Pt; inPath: (i: number) => string; outPath: (i: number) => string };
const spread = (i: number, n: number, from: number, to: number) => from + (i * (to - from)) / (n - 1);

// Desktop: apps left, Agentflare centre, destinations right.
const ROW: Layout = (() => {
  const w = 1200, h = 400, cy = h / 2, x0 = 430, x1 = 770;
  const src = (i: number) => ({ x: 104, y: spread(i, AIS.length, 45, h - 45) });
  const dst = (i: number) => ({ x: 1096, y: spread(i, DESTS.length, 45, h - 45) });
  return {
    w, h, tile: 56, card: { x: x0, y: cy, w: x1 - x0 }, src, dst,
    inPath: (i) => { const p = src(i); return `M ${p.x + 28} ${p.y} C 300 ${p.y}, 290 ${cy}, ${x0} ${cy}`; },
    outPath: (i) => { const p = dst(i); return `M ${x1} ${cy} C 910 ${cy}, 900 ${p.y}, ${p.x - 28} ${p.y}`; },
  };
})();

// Mobile: apps on top, Agentflare centre, destinations below.
const COLUMN: Layout = (() => {
  const w = 360, h = 460, cx = w / 2, y0 = 180, y1 = 280;
  const src = (i: number) => ({ x: spread(i, AIS.length, 30, w - 30), y: 30 });
  const dst = (i: number) => ({ x: spread(i, DESTS.length, 30, w - 30), y: h - 30 });
  return {
    w, h, tile: 42, card: { x: 20, y: (y0 + y1) / 2, w: w - 40 }, src, dst,
    inPath: (i) => { const p = src(i); return `M ${p.x} ${p.y + 21} C ${p.x} 120, ${cx} 100, ${cx} ${y0}`; },
    outPath: (i) => { const p = dst(i); return `M ${cx} ${y1} C ${cx} 360, ${p.x} 340, ${p.x} ${p.y - 21}`; },
  };
})();

/** AI apps reach what the agent can use, always through Agentflare in the middle. */
function Flow() {
  const tick = useTick(1000);
  const step = tick % 5;
  const pair = Math.floor(tick / 5);
  const a = pair % AIS.length;
  const d = (pair + Math.floor(pair / AIS.length)) % DESTS.length;
  const status = [`Request from ${AIS[a].label}`, `Resolving ${AGENT}`, ...DESTS[d].steps][step];
  const props = { step, pair, a, d, status, tick };
  return (
    <div className="mt-12">
      <div className="hidden md:block"><FlowDiagram layout={ROW} labels {...props} /></div>
      <div className="mx-auto max-w-[400px] md:hidden"><FlowDiagram layout={COLUMN} {...props} /></div>
    </div>
  );
}

function FlowDiagram({ layout: l, labels, step, pair, a, d, status, tick }: { layout: Layout; labels?: boolean; step: number; pair: number; a: number; d: number; status: string; tick: number }) {
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const dotted = { fill: "none", stroke: "rgba(255,255,255,.16)", strokeWidth: 1.5, strokeDasharray: "2 6", strokeLinecap: "round" as const };
  const lit = { fill: "none", stroke: "#ff6a2b", strokeWidth: 2.2, strokeDasharray: "1", pathLength: 1, className: "animate-[draw_.8s_ease-out_both] drop-shadow-[0_0_6px_#ff6a2b]" };
  return (
    <div className="relative mx-auto max-w-[1200px]" style={{ aspectRatio: `${l.w} / ${l.h}` }}>
      <svg viewBox={`0 0 ${l.w} ${l.h}`} className="absolute inset-0 size-full" aria-hidden>
        {AIS.map((_, i) => <path key={`l${i}`} d={l.inPath(i)} {...dotted} />)}
        {DESTS.map((_, i) => <path key={`r${i}`} d={l.outPath(i)} {...dotted} />)}
        <path key={`la${pair}`} d={l.inPath(a)} {...lit} />
        {step >= 3 && <path key={`ra${pair}`} d={l.outPath(d)} {...lit} />}
      </svg>

      {AIS.map((app, i) => (
        <Node key={app.src} at={l.src(i)} layout={l} active={i === a} label={labels ? app.label : undefined} side="left">
          <Brand src={app.src} size={l.tile > 50 ? 22 : 18} />
        </Node>
      ))}
      {DESTS.map((t, i) => (
        <Node key={t.label} at={l.dst(i)} layout={l} active={i === d && step >= 3} label={labels ? t.label : undefined} side="right">
          {t.src ? <Brand src={t.src} size={l.tile > 50 ? 22 : 18} /> : t.icon && <t.icon className="size-5 text-white" />}
        </Node>
      ))}

      <div className="absolute -translate-y-1/2" style={{ left: pct(l.card.x, l.w), top: pct(l.card.y, l.h), width: pct(l.card.w, l.w) }}>
        <div className="rounded-2xl bg-gradient-to-b from-[#ff6a2b] to-[#ff6a2b]/20 p-px shadow-[0_0_60px_-10px_rgba(255,95,31,.55)]">
          <div className="rounded-2xl bg-[#161210] p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#ff5f1f]/15 ring-1 ring-[#ff6a2b]/40"><Image src="/logo-mark.png" alt="" aria-hidden width={30} height={16} /></span>
              <span className="min-w-0">
                <span className="block text-xs text-white/50">Agentflare agent</span>
                <span className="block truncate font-mono text-[15px] text-white">{AGENT}</span>
              </span>
            </div>
            <div className={cn("mt-3 flex items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[12px] transition-colors duration-300", step === 4 ? "border-[#3ddc84]/40 bg-[#3ddc84]/10 text-[#7dffb0]" : "border-white/10 bg-white/[.04] text-white/80")}>
              {step === 4 ? <Check className="size-3.5 shrink-0" strokeWidth={3} /> : <Loader2 className="size-3.5 shrink-0 animate-spin text-[#ff7a3d]" />}
              <span key={tick} className="truncate animate-in fade-in slide-in-from-bottom-1 duration-300">{status}</span>
            </div>
          </div>
        </div>
        {labels && <p className="mt-3 text-center font-mono text-[11px] text-white/40">ENS records checked on every call</p>}
      </div>
    </div>
  );
}

function Node({ at, layout: l, active, label, side, children }: { at: Pt; layout: Layout; active: boolean; label?: string; side: "left" | "right"; children: React.ReactNode }) {
  return (
    <div className="absolute size-0" style={{ left: `${(at.x / l.w) * 100}%`, top: `${(at.y / l.h) * 100}%` }}>
      <span className={cn("absolute top-1/2 left-1/2 grid -translate-1/2 place-items-center rounded-2xl border bg-[#1a1a1a] transition-all duration-300", active ? "border-[#ff6a2b] shadow-[0_0_0_4px_rgba(255,95,31,.18),0_0_24px_rgba(255,95,31,.35)]" : "border-white/10")} style={{ width: l.tile, height: l.tile }}>{children}</span>
      {label && (
        <span className={cn("absolute top-1/2 -translate-y-1/2 text-sm whitespace-nowrap transition-colors duration-300", side === "left" ? "right-11 text-right" : "left-11", active ? "text-white" : "text-white/50")}>{label}</span>
      )}
    </div>
  );
}

function Feature({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="border-dashed border-white/10 px-8 py-10 md:border-r md:last:border-r-0">
      <Icon className="size-7 text-white/85" strokeWidth={1.5} />
      <h3 className="mt-5 text-lg font-medium">{title}</h3>
      <p className="mt-2 leading-relaxed text-white/60">{text}</p>
    </div>
  );
}
