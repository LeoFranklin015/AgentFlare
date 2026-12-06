"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Bot, Check, FileCode2, Fingerprint, Globe, KeyRound, Loader2, Mail, Plug, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const DOTS = "radial-gradient(rgba(255,255,255,.22) 1px, transparent 1.2px)";
const AGENT = "research.agentflare.eth";
const NAMES = [AGENT, "shopper.agentflare.eth", "support.agentflare.eth"];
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
          <a href="#trace" className="hover:text-white">How it works</a>
          <a href="#name" className="hover:text-white">The name</a>
          <a href="#control" className="hover:text-white">Owner control</a>
        </nav>
        <button type="button" onClick={signIn} disabled={signingIn} className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-70">Log in</button>
      </header>

      <section className="p-2 md:p-3">
        <div className="relative overflow-hidden rounded-2xl bg-[#ff5f1f] px-5 pt-24 pb-10 text-center md:px-6 md:pt-32">
          <div className="pointer-events-none absolute inset-0 [background-size:7px_7px] opacity-60" style={{ backgroundImage: DOTS }} />
          <div className="pointer-events-none absolute inset-x-0 -bottom-40 mx-auto h-80 w-[70%] rounded-[50%] bg-[radial-gradient(closest-side,#fff7d6,#ffd27a_35%,rgba(255,150,60,.55)_65%,transparent)] blur-xl" />
          <div className="relative mx-auto max-w-4xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-white">
              <Brand src="ens" size={12} />Built on ENS
            </span>
            <h1 className="mt-6 text-[44px] leading-[1.05] font-medium tracking-[-0.02em] text-white text-balance md:text-[76px]">The network layer<span className="text-white/70"> for your agent</span></h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/90">One ENS name gives your agent an identity, an inbox, app logins and a wallet with limits. You can turn any of it off on-chain.</p>
            <button type="button" onClick={signIn} disabled={signingIn} className="mt-9 inline-flex items-center gap-2 rounded-full bg-[#fffaf2] px-7 py-3.5 text-[15px] font-medium text-[#1b1b1b] shadow-[0_10px_30px_-10px_rgba(0,0,0,.45)] transition hover:-translate-y-0.5 disabled:opacity-70">
              <Fingerprint className="size-4" />{cta}
            </button>
            <p className="mt-4 text-xs text-white/75">No extension, no seed phrase. Your passkey is a JAW smart account.</p>
          </div>
          <Capabilities />
          <Brands />
        </div>
      </section>

      <section id="trace" className="relative mx-auto max-w-[1320px] border-x border-dashed border-white/10 px-5 py-20 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">Every call checks the name first.</h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-white/65">Apps hold a scoped token, never the agent. Before any tool runs, the Agentflare edge reads the agent&apos;s ENS records, so a change on-chain applies to the very next call.</p>
        <Flow />
      </section>

      <section id="name" className="relative mx-auto max-w-[1320px] border-x border-t border-dashed border-white/10 px-5 pt-20 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">The name is the agent.</h2>
        <p className="mx-auto mt-4 max-w-xl text-center text-white/65">Its records hold the email, the apps it trusts and what each may do. Resolve the name and you know exactly what the agent is allowed to do.</p>
        <Network />
      </section>

      <section id="control" className="mx-auto grid max-w-[1320px] border-x border-t border-dashed border-white/10 md:grid-cols-3">
        <Feature icon={KeyRound} title="You hold the name" text="The agent's name, roles and liveness sit under your passkey. Pause it or drop an app with one ENS update." />
        <Feature icon={Plug} title="Apps are subnames" text="ChatGPT, Claude or Grok connect over OAuth and MCP. Each one gets its own subname, scopes and session key." />
        <Feature icon={ShieldCheck} title="Money with limits" text="Payments come from your JAW account through a daily ETH or USDC cap per app, enforced on-chain, with no popup." />
      </section>

      <footer className="mx-auto flex max-w-[1320px] flex-col items-center justify-between gap-4 border-x border-t border-dashed border-white/10 px-8 py-10 text-sm text-white/55 md:flex-row">
        <span className="flex items-center gap-2"><Image src="/logo-mark.png" alt="" aria-hidden width={30} height={16} />Agentflare · Sepolia testnet · ENSv2</span>
        <button type="button" onClick={signIn} disabled={signingIn} className="inline-flex items-center gap-1.5 text-white hover:text-brand">Open the console<ArrowRight className="size-4" /></button>
      </footer>
    </div>
  );
}

/** Four cards for what the name gives the agent; one at a time is switched off and back on, as the owner can on-chain. */
function Capabilities() {
  const tick = useTick(1400);
  const off = tick % 3 === 2 ? Math.floor(tick / 3) % 4 : -1;
  const spent = [1.2, 2.4, 3.1, 4.3][Math.floor(tick / 2) % 4];
  return (
    <div className="relative mx-auto mt-16 grid max-w-5xl grid-cols-1 gap-3 text-left sm:grid-cols-2 lg:grid-cols-4">
      <Capability title="Identity" icon={<Brand src="ens" />} off={off === 0} foot="ENSv2 · Sepolia"><TypedName /></Capability>
      <Capability title="Inbox" icon={<Mail className="size-4" />} off={off === 1} foot={tick % 2 ? "code 482913 · from shop" : "Order #1042 confirmed"}>
        <span className="truncate">research@agents…</span>
      </Capability>
      <Capability title="App logins" icon={<Plug className="size-4" />} off={off === 2} foot="OAuth + MCP · own subnames">
        <span className="flex -space-x-1.5">{AI_APPS.map((a) => <span key={a.src} className="grid size-6 place-items-center rounded-full bg-[#1b1b1b] ring-2 ring-[#3a1a0c]"><Brand src={a.src} size={12} /></span>)}</span>
        <span className="ml-2">3 connected</span>
      </Capability>
      <Capability title="Wallet" icon={<Brand src="jaw" size={30} className="h-3 w-auto" />} off={off === 3} foot={<span className="block h-1 overflow-hidden rounded-full bg-white/15"><span className="block h-full rounded-full bg-[#ffd27a] transition-all duration-700" style={{ width: `${(spent / 5) * 100}%` }} /></span>}>
        {spent.toFixed(2)} / 5 USDC
      </Capability>
    </div>
  );
}

function Capability({ title, icon, off, foot, children }: { title: string; icon: React.ReactNode; off: boolean; foot: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-xl bg-[#1b1b1b]/85 p-4 ring-1 backdrop-blur transition-all duration-500", off ? "opacity-60 ring-white/10 grayscale" : "ring-white/20 shadow-[0_12px_30px_-12px_rgba(0,0,0,.5)]")}>
      <div className="flex items-center gap-2 text-[13px] text-white/70">
        <span className="text-[#ff7a3d]">{icon}</span>{title}
        <span className={cn("ml-auto flex h-4 w-7 items-center rounded-full p-0.5 transition-colors duration-300", off ? "bg-white/20" : "bg-[#3ddc84]")}>
          <span className={cn("size-3 rounded-full bg-white transition-transform duration-300", off ? "" : "translate-x-3")} />
        </span>
      </div>
      <div className="mt-3 flex h-6 items-center font-mono text-[12px] text-white">{off ? <span className="text-white/50">off · set on-chain</span> : children}</div>
      <div className="mt-2 min-h-4 font-mono text-[11px] text-white/45">{foot}</div>
    </div>
  );
}

/** Types out example agent names one after another. */
function TypedName() {
  const [i, setI] = useState(0);
  const [len, setLen] = useState(0);
  const [back, setBack] = useState(false);
  const name = NAMES[i];
  useEffect(() => {
    const done = !back && len === name.length;
    const t = setTimeout(() => {
      if (done) return setBack(true);
      if (back && len === 0) { setBack(false); setI((i + 1) % NAMES.length); return; }
      setLen(len + (back ? -1 : 1));
    }, done ? 2200 : back ? 25 : 60);
    return () => clearTimeout(t);
  }, [i, len, back, name.length]);
  return <span className="truncate">{name.slice(0, len)}<span className="ml-px inline-block h-3.5 w-[2px] translate-y-0.5 animate-pulse bg-white" /></span>;
}

/** Scrolling strip of what Agentflare is built on and works with. */
function Brands() {
  const row = (copy: string) => BRANDS.map((b) => (
    <span key={`${copy}-${b.src}`} className="flex shrink-0 items-center gap-2 text-[15px] font-medium text-white">
      <Image src={`/brands/${b.src}.svg`} alt={b.label ?? b.src} width={b.w ?? 20} height={20} className="h-5 w-auto" />{b.label}
    </span>
  ));
  return (
    <div className="relative mx-auto mt-16 max-w-4xl">
      <p className="text-xs font-medium tracking-[0.16em] text-white/75 uppercase">Built on ENS and JAW · works with your AI</p>
      <div className="mt-5 overflow-hidden opacity-90 [mask-image:linear-gradient(90deg,transparent,black_15%,black_85%,transparent)]">
        <div className="flex w-max animate-[marquee_28s_linear_infinite] gap-14 pr-14">{row("a")}{row("b")}</div>
      </div>
    </div>
  );
}

const AIS = [...AI_APPS.slice(0, 2), { src: "googlegemini", label: "Gemini", sub: "gemini" }, AI_APPS[2], { src: "cursor", label: "Cursor", sub: "cursor" }, { src: "perplexity", label: "Perplexity", sub: "perplexity" }];
const DESTS: { label: string; src?: string; icon?: LucideIcon; steps: [string, string, string] }[] = [
  { label: "Its inbox", icon: Mail, steps: ["scope inbox:read", "Reading the one-time code", "Code 482913"] },
  { label: "Shopify", src: "shopify", steps: ["lease active · 29 days", "Checking out as research@agents…", "Order #1042 placed"] },
  { label: "USDC", src: "circle", steps: ["cap 4.99 of 5 USDC", "Paying 4.99 USDC", "Paid · 0x5f3c…"] },
  { label: "Any website", icon: Globe, steps: ["scope identity", "Signing up with its own email", "Account created"] },
  { label: "Ethereum", src: "ethereum", steps: ["cap 0.002 of 0.01 ETH", "Sending 0.002 ETH", "Confirmed on Sepolia"] },
  { label: "Contracts", icon: FileCode2, steps: ["allowed call deposit()", "Calling deposit(5 USDC)", "Confirmed on Sepolia"] },
];

type Pt = { x: number; y: number };
type Layout = { w: number; h: number; tile: number; card: { x: number; y: number; w: number }; src: (i: number) => Pt; dst: (i: number) => Pt; inPath: (i: number) => string; outPath: (i: number) => string };
const spread = (i: number, n: number, from: number, to: number) => from + (i * (to - from)) / (n - 1);

// Desktop: apps left, Agentflare centre, destinations right.
const ROW: Layout = (() => {
  const w = 1200, h = 470, cy = h / 2, x0 = 430, x1 = 770;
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
  const w = 360, h = 500, cx = w / 2, y0 = 200, y1 = 300;
  const src = (i: number) => ({ x: spread(i, AIS.length, 30, w - 30), y: 30 });
  const dst = (i: number) => ({ x: spread(i, DESTS.length, 30, w - 30), y: h - 30 });
  return {
    w, h, tile: 42, card: { x: 20, y: (y0 + y1) / 2, w: w - 40 }, src, dst,
    inPath: (i) => { const p = src(i); return `M ${p.x} ${p.y + 21} C ${p.x} 130, ${cx} 110, ${cx} ${y0}`; },
    outPath: (i) => { const p = dst(i); return `M ${cx} ${y1} C ${cx} 390, ${p.x} 370, ${p.x} ${p.y - 21}`; },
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

const NODES: { icon: LucideIcon; label: string; record: string; x: number; y: number }[] = [
  { icon: Mail, label: "Inbox", record: "text: email", x: 300, y: 120 },
  { icon: Plug, label: "Apps", record: "subnames", x: 720, y: 150 },
  { icon: Wallet, label: "Wallet", record: "addr + caps", x: 690, y: 410 },
  { icon: Fingerprint, label: "Owner", record: "roles", x: 320, y: 420 },
];

/** A dotted sphere with the agent at its centre, linked to what its ENS name holds. */
function Network() {
  const dots: { x: number; y: number; o: number }[] = [];
  for (let y = 20; y < 540; y += 10) {
    for (let x = 240; x < 780; x += 10) {
      const dx = (x - 510) / 270, dy = (y - 280) / 260, d = dx * dx + dy * dy;
      if (d > 1) continue;
      const land = Math.sin(x * 0.021) + Math.cos(y * 0.027) + Math.sin((x + y) * 0.013);
      if (land > 0.35) dots.push({ x, y, o: 0.25 + 0.6 * (1 - d) });
    }
  }
  const curve = (n: (typeof NODES)[number]) => `M510 280 Q ${(510 + n.x) / 2} ${Math.min(280, n.y) - 60} ${n.x} ${n.y}`;
  return (
    <div className="relative mx-auto mt-6 max-w-[1020px]">
      <svg viewBox="0 0 1020 560" className="w-full" aria-hidden>
        <defs>
          <radialGradient id="glow"><stop offset="0" stopColor="#ff5f1f" stopOpacity=".28" /><stop offset="1" stopColor="#ff5f1f" stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx="510" cy="280" r="275" fill="none" stroke="rgba(255,255,255,.08)" />
        <ellipse cx="510" cy="280" rx="120" ry="275" fill="none" stroke="rgba(255,255,255,.06)">
          <animate attributeName="rx" values="120;270;120" dur="14s" repeatCount="indefinite" />
        </ellipse>
        <ellipse cx="510" cy="280" rx="275" ry="90" fill="none" stroke="rgba(255,255,255,.06)" />
        {dots.map((d, k) => <circle key={`${d.x}-${d.y}`} cx={d.x} cy={d.y} r="1.9" fill="#ff5f1f" opacity={d.o} className={k % 9 === 0 ? "animate-pulse" : undefined} />)}
        <circle cx="510" cy="280" r="150" fill="url(#glow)" />
        {NODES.map((n, k) => (
          <g key={n.label}>
            <path d={curve(n)} fill="none" stroke="#ff6a2b" strokeWidth="1.6" className="[stroke-dasharray:5_6] animate-[dash_1.6s_linear_infinite]" />
            <circle r="4" fill="#ffd27a"><animateMotion dur="2.4s" begin={`${k * 0.6}s`} repeatCount="indefinite" path={curve(n)} /></circle>
          </g>
        ))}
      </svg>
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
        <div className="relative mx-auto grid size-16 place-items-center rounded-full bg-[#ff5f1f] shadow-[0_0_0_8px_rgba(255,95,31,.18),0_0_40px_rgba(255,95,31,.6)]">
          <span className="absolute inset-0 animate-ping rounded-full bg-[#ff5f1f]/40 [animation-duration:2.5s]" />
          <Bot className="relative size-7 text-white" />
        </div>
        <span className="mt-2 block rounded-full bg-black/60 px-3 py-1 font-mono text-xs text-white">{AGENT}</span>
      </div>
      {NODES.map((n) => (
        <div key={n.label} className="absolute -translate-x-1/2 -translate-y-1/2 text-center" style={{ left: `${(n.x / 1020) * 100}%`, top: `${(n.y / 560) * 100}%` }}>
          <div className="mx-auto grid size-12 place-items-center rounded-full border border-[#ff6a2b] bg-[#1a1a1a] text-[#ff6a2b]"><n.icon className="size-5" /></div>
          <span className="mt-1.5 block text-xs text-white/80">{n.label}</span>
          <span className="block font-mono text-[10px] text-white/40 max-md:hidden">{n.record}</span>
        </div>
      ))}
      <Callout className="top-[30%] left-0" title="Signs up by itself">Uses its own email address and reads the one-time code from its inbox.</Callout>
      <Callout className="top-[58%] right-0" title="Pays inside your limits">Each app gets its own JAW session key with a daily cap enforced on-chain.</Callout>
    </div>
  );
}

function Callout({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("absolute hidden w-64 border border-dashed border-[#ff6a2b]/80 bg-[#111]/85 px-4 py-3 text-sm leading-snug text-[#ff7a3d] md:block", className)}>
      <span className="absolute -top-px -left-px size-2.5 border-t-2 border-l-2 border-[#ff6a2b]" />
      <span className="absolute -right-px -bottom-px size-2.5 border-r-2 border-b-2 border-[#ff6a2b]" />
      <b className="block text-base font-medium">{title}</b>{children}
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
