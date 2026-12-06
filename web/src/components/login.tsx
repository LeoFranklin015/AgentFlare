"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Bot, Check, Fingerprint, KeyRound, Mail, Plug, ShieldCheck, Wallet, X, type LucideIcon } from "lucide-react";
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
        <Trace />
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

const CHECKS: { label: string; target: (app: string) => string; src: string; ok: string; at: number; w: number; ms: string }[] = [
  { label: "Resolve name", target: () => AGENT, src: "ENS", ok: "status: active", at: 0, w: 22, ms: "12ms" },
  { label: "App lease", target: (app) => `${app}.research…`, src: "ENS", ok: "29 days left", at: 22, w: 10, ms: "4ms" },
  { label: "Scope record", target: () => "wallet:spend", src: "ENS", ok: "allowed", at: 32, w: 8, ms: "3ms" },
  { label: "Spend cap", target: () => "JAW permission", src: "Sepolia", ok: "0.99 of 5 USDC", at: 40, w: 16, ms: "9ms" },
  { label: "Run tool", target: () => "wallet_send 0.99 USDC", src: "MCP", ok: "confirmed 0x5f3c…", at: 56, w: 44, ms: "1.4s" },
];
const CYCLE = 18;

/**
 * A request trace on loop: a call passes every check, the owner pauses the agent on-chain, the next call is
 * refused at the first check, then the owner resumes it.
 */
function Trace() {
  const tick = useTick(650);
  const t = tick % CYCLE;
  const app = AI_APPS[Math.floor(tick / CYCLE) % AI_APPS.length];
  const paused = t >= 9 && t < 16;
  const refused = t >= 11;
  const shown = refused ? (t >= 12 ? 1 : 0) : Math.min(t, CHECKS.length);
  const done = refused ? t >= 13 : t >= 6;
  const ownerTx = t >= 9 && t < 11 ? "paused" : t >= 16 ? "active" : null;
  return (
    <div className="mt-14 grid gap-4 lg:grid-cols-[320px_1fr]">
      <TracePanel title={`ENS records · ${AGENT}`}>
        <Record k="status" v={paused ? "paused" : "active"} hot={ownerTx !== null} bad={paused} />
        <Record k={`lease.${app.sub}`} v="29d" />
        <Record k={`scopes.${app.sub}`} v="inbox wallet:spend" />
        <Record k="cap.usdc" v="5 / day" />
        <div className={cn("mt-4 border border-dashed px-3 py-2.5 font-mono text-[11px] leading-relaxed transition-all duration-500", ownerTx ? "border-[#ff6a2b] bg-[#ff5f1f]/10 text-[#ffb08a]" : "border-white/10 text-white/35")}>
          <span className="flex items-center gap-1.5"><Fingerprint className="size-3.5" />owner passkey</span>
          {ownerTx ? `setText("status", "${ownerTx}") · mined` : "no pending changes"}
        </div>
      </TracePanel>

      <TracePanel title="Live trace" accent>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[12px]">
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-white/80">POST /mcp</span>
          <span className="text-white/70">tools/call</span>
          <span className="flex items-center gap-1.5 text-white"><Brand src={app.src} size={13} />{app.sub}.research.agentflare.eth</span>
          <span className="ml-auto text-white/35">{refused ? "call #2" : "call #1"}</span>
        </div>
        <div className="mt-4 divide-y divide-dashed divide-white/10 border-y border-dashed border-white/10">
          {CHECKS.map((c, k) => {
            const visible = k < shown;
            const failed = refused && k === 0 && visible;
            const skipped = refused && k > 0 && done;
            return (
              <div key={c.label} className={cn("grid grid-cols-[18px_1fr_auto] items-center gap-3 py-2.5 font-mono text-[12px] transition-opacity duration-300 md:grid-cols-[18px_150px_1fr_220px]", visible || skipped ? "opacity-100" : "opacity-25")}>
                <span className={cn("grid size-4 place-items-center rounded-full", failed ? "bg-[#ff4d4d] text-black" : visible ? "bg-[#3ddc84] text-black" : "border border-white/25")}>
                  {failed ? <X className="size-2.5" strokeWidth={3} /> : visible && <Check className="size-2.5" strokeWidth={3} />}
                </span>
                <span className="text-white/85">{c.label}<span className="ml-2 rounded bg-white/[.07] px-1 text-[10px] text-white/45">{c.src}</span></span>
                <span className="relative hidden h-2 md:block">
                  <span className="absolute inset-y-0 rounded-sm bg-white/[.06]" style={{ left: `${c.at}%`, width: `${c.w}%` }} />
                  {visible && <span className={cn("absolute inset-y-0 animate-[grow_.5s_ease-out] rounded-sm", failed ? "bg-[#ff4d4d]" : "bg-[#ff6a2b]")} style={{ left: `${c.at}%`, width: `${c.w}%` }} />}
                </span>
                <span className={cn("truncate text-right", failed ? "text-[#ff7b7b]" : skipped ? "text-white/30" : "text-white/55")}>
                  {failed ? "status: paused" : skipped ? "skipped" : visible ? `${c.ok} · ${c.ms}` : c.target(app.sub)}
                </span>
              </div>
            );
          })}
        </div>
        <div className={cn("mt-4 flex items-center gap-2 font-mono text-[13px] transition-all duration-300", done ? "opacity-100" : "opacity-0")}>
          {refused
            ? <><span className="rounded bg-[#ff4d4d]/15 px-1.5 py-0.5 text-[#ff7b7b]">403</span><span className="text-white/80">refused · the owner paused this agent</span></>
            : <><span className="rounded bg-[#3ddc84]/15 px-1.5 py-0.5 text-[#3ddc84]">200</span><span className="text-white/80">paid 0.99 USDC from the app&apos;s session key</span></>}
        </div>
      </TracePanel>
    </div>
  );
}

function TracePanel({ title, accent, children }: { title: string; accent?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("relative border border-dashed p-5", accent ? "border-[#ff6a2b]/70 bg-[#161210]" : "border-white/15 bg-[#141414]")}>
      <span className="absolute -top-px -left-px size-2.5 border-t-2 border-l-2 border-[#ff6a2b]" />
      <span className="absolute -right-px -bottom-px size-2.5 border-r-2 border-b-2 border-[#ff6a2b]" />
      <b className={cn("block truncate font-mono text-[11px] font-normal tracking-[0.12em] uppercase", accent ? "text-[#ff7a3d]" : "text-white/55")}>{title}</b>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Record({ k, v, hot, bad }: { k: string; v: string; hot?: boolean; bad?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 border-b border-dashed border-white/10 py-2 font-mono text-[12px] transition-colors duration-500", hot && "bg-[#ff5f1f]/10")}>
      <span className="text-white/45">{k}</span>
      <span className={cn("truncate transition-colors duration-500", bad ? "text-[#ff7b7b]" : "text-white/85")}>{v}</span>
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
