"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Bot, Check, Fingerprint, Inbox, KeyRound, Mail, Plug, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const DOTS = "radial-gradient(rgba(255,255,255,.22) 1px, transparent 1.2px)";
const NAMES = ["research.agentflare.eth", "shopper.agentflare.eth", "support.agentflare.eth", "chatgpt.research.agentflare.eth"];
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

/** Landing page for signed-out visitors: the pitch, a map of what an agent's ENS name holds, and passkey sign-in. */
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
          <a href="#name" className="hover:text-white">The name</a>
          <a href="#edge" className="hover:text-white">How it works</a>
          <a href="#control" className="hover:text-white">Owner control</a>
        </nav>
        <button type="button" onClick={signIn} disabled={signingIn} className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-70">Log in</button>
      </header>

      <section className="p-2 md:p-3">
        <div className="relative overflow-hidden rounded-2xl bg-[#ff5f1f] px-6 pt-24 pb-10 text-center md:pt-32">
          <div className="pointer-events-none absolute inset-0 [background-size:7px_7px] opacity-60" style={{ backgroundImage: DOTS }} />
          <div className="pointer-events-none absolute inset-x-0 -bottom-40 mx-auto h-80 w-[70%] rounded-[50%] bg-[radial-gradient(closest-side,#fff7d6,#ffd27a_35%,rgba(255,150,60,.55)_65%,transparent)] blur-xl" />
          <div className="relative mx-auto max-w-4xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-white">
              <Image src="/brands/ens.svg" alt="" aria-hidden width={12} height={12} />Agent identity on ENS
            </span>
            <h1 className="mt-6 text-[44px] leading-[1.05] font-medium tracking-[-0.02em] text-white md:text-[72px]">Give your agent an ENS name.<span className="text-white/70"> Let it act on its own.</span></h1>
            <TypedName />
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/90">One ENS name becomes your agent&apos;s identity, email address, app connections and spending limits. It signs up, logs in and pays on its own, and you control every permission from your passkey.</p>
            <button type="button" onClick={signIn} disabled={signingIn} className="mt-9 inline-flex items-center gap-2 rounded-full bg-[#fffaf2] px-7 py-3.5 text-[15px] font-medium text-[#1b1b1b] shadow-[0_10px_30px_-10px_rgba(0,0,0,.45)] transition hover:-translate-y-0.5 disabled:opacity-70">
              <Fingerprint className="size-4" />{cta}
            </button>
            <p className="mt-4 text-xs text-white/75">No extension, no seed phrase. Your passkey is a JAW smart account.</p>
          </div>
          <Brands />
        </div>
      </section>

      <section id="name" className="relative mx-auto max-w-[1320px] border-x border-dashed border-white/10 px-5 pt-20 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">The name is the agent.</h2>
        <p className="mx-auto mt-4 max-w-xl text-center text-white/65">Its records hold the email, the apps it trusts and what each may do. Resolve the name and you know exactly what the agent is allowed to do.</p>
        <Network />
      </section>

      <section id="edge" className="relative mx-auto max-w-[1320px] border-x border-t border-dashed border-white/10 px-5 py-20 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">Every call resolves the name first.</h2>
        <p className="mx-auto mt-4 max-w-2xl text-center text-white/65">Apps hold a scoped OAuth token, never the agent. Before any tool runs, the Agentflare edge reads the agent&apos;s ENS records. Change a record and the next call follows it.</p>
        <EdgePath />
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
    }, done ? 1800 : back ? 25 : 55);
    return () => clearTimeout(t);
  }, [i, len, back, name.length]);
  return (
    <div className="mt-7 inline-flex h-11 items-center gap-2 rounded-full bg-black/25 px-5 font-mono text-[15px] text-white ring-1 ring-white/25 backdrop-blur md:text-lg">
      <span className="size-2 rounded-full bg-[#7dffb0] shadow-[0_0_8px_#7dffb0]" />
      {name.slice(0, len)}<span className="-ml-1 h-5 w-[2px] animate-pulse bg-white" />
    </div>
  );
}

/** Scrolling strip of what Agentflare is built on and works with. */
function Brands() {
  const row = BRANDS.map((b) => (
    <span key={b.src} className="flex shrink-0 items-center gap-2 text-[15px] font-medium text-white">
      <Image src={`/brands/${b.src}.svg`} alt={b.label ?? b.src} width={b.w ?? 20} height={20} className="h-5 w-auto" />{b.label}
    </span>
  ));
  return (
    <div className="relative mx-auto mt-24 max-w-4xl">
      <p className="text-xs font-medium tracking-[0.16em] text-white/75 uppercase">Built on ENS and JAW · works with your AI</p>
      <div className="mt-5 overflow-hidden opacity-90 [mask-image:linear-gradient(90deg,transparent,black_15%,black_85%,transparent)]">
        <div className="flex w-max animate-[marquee_28s_linear_infinite] gap-14 pr-14">{row}{row.map((r) => <span key={`${r.key}-2`} className="contents">{r}</span>)}</div>
      </div>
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
        <span className="mt-2 block rounded-full bg-black/60 px-3 py-1 font-mono text-xs text-white">research.agentflare.eth</span>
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

const APPS = [{ src: "openai", label: "ChatGPT" }, { src: "claude", label: "Claude" }, { src: "grok", label: "Grok" }];
const CHECKS = ["Name resolves, agent is active", "App subname has a live lease", "Scope record allows this tool", "Payment fits today's cap"];
const GETS: { icon: LucideIcon; label: string; sub: string }[] = [
  { icon: KeyRound, label: "Identity", sub: "research.agentflare.eth" },
  { icon: Inbox, label: "Inbox", sub: "email and one-time codes" },
  { icon: Wallet, label: "Wallet", sub: "capped JAW session key" },
];
const STEPS = CHECKS.length + 3;

/** An app's call travelling through the edge: each ENS check lights up, then the agent's tools open. */
function EdgePath() {
  const [tick, setTick] = useState(0);
  const step = tick % (STEPS + 2);
  const app = Math.floor(tick / (STEPS + 2)) % APPS.length;
  useEffect(() => {
    const t = setTimeout(() => setTick((n) => n + 1), step === 0 ? 1200 : 700);
    return () => clearTimeout(t);
  }, [tick, step]);
  const passed = Math.max(0, Math.min(CHECKS.length, step - 1));
  const through = step > CHECKS.length + 1;
  return (
    <div className="mt-14 grid items-stretch gap-0 lg:grid-cols-[1fr_72px_1.15fr_72px_1fr]">
      <Panel title="Apps · OAuth + MCP">
        {APPS.map((a, k) => (
          <Row key={a.src} active={k === app && step > 0}>
            <Image src={`/brands/${a.src}.svg`} alt="" aria-hidden width={16} height={16} />{a.label}
            <span className="ml-auto font-mono text-[11px] text-white/40">{a.src === "openai" ? "chatgpt" : a.src}.research</span>
          </Row>
        ))}
      </Panel>
      <Wire active={step === 1} />
      <Panel title="Agentflare edge" accent>
        <ul className="space-y-3">
          {CHECKS.map((c, k) => {
            const on = k < passed;
            return (
              <li key={c} className={cn("flex items-center gap-3 text-sm transition-colors duration-300", on ? "text-white" : "text-white/40")}>
                <span className={cn("grid size-5 place-items-center rounded-full border transition-all duration-300", on ? "border-[#ff6a2b] bg-[#ff6a2b] text-black shadow-[0_0_12px_#ff6a2b]" : "border-white/20 text-transparent")}><Check className="size-3" strokeWidth={3} /></span>
                {c}
              </li>
            );
          })}
        </ul>
        <p className="mt-5 border-t border-dashed border-white/15 pt-4 font-mono text-[11px] text-white/45">any check fails → the call is refused</p>
      </Panel>
      <Wire active={step === CHECKS.length + 2} />
      <Panel title="The agent gets">
        {GETS.map((g) => (
          <Row key={g.label} active={through}>
            <g.icon className="size-4 text-[#ff6a2b]" />{g.label}<span className="ml-auto truncate text-xs text-white/40">{g.sub}</span>
          </Row>
        ))}
      </Panel>
    </div>
  );
}

function Panel({ title, accent, children }: { title: string; accent?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("relative border border-dashed p-5", accent ? "border-[#ff6a2b]/80 bg-[#ff5f1f]/[.06]" : "border-white/15 bg-[#141414]")}>
      <span className="absolute -top-px -left-px size-2.5 border-t-2 border-l-2 border-[#ff6a2b]" />
      <span className="absolute -right-px -bottom-px size-2.5 border-r-2 border-b-2 border-[#ff6a2b]" />
      <b className={cn("block font-mono text-[11px] font-normal tracking-[0.14em] uppercase", accent ? "text-[#ff7a3d]" : "text-white/55")}>{title}</b>
      <div className="mt-4 space-y-2.5">{children}</div>
    </div>
  );
}

function Row({ active, children }: { active?: boolean; children: React.ReactNode }) {
  return <div className={cn("flex items-center gap-2.5 border px-3 py-2.5 text-sm transition-all duration-500", active ? "border-[#ff6a2b]/70 bg-[#ff5f1f]/10 text-white" : "border-white/10 bg-[#111] text-white/75")}>{children}</div>;
}

/** Dashed connector between panels; a packet runs along it while `active`. */
function Wire({ active }: { active: boolean }) {
  return (
    <div className="relative mx-auto h-12 w-px lg:h-px lg:w-full lg:self-center">
      <div className="absolute inset-0 border-l border-dashed border-[#ff6a2b]/60 lg:border-t lg:border-l-0" />
      {active && <span className="absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ffd27a] shadow-[0_0_12px_#ffb547] max-lg:animate-[travel-y_.7s_linear] lg:top-1/2 lg:animate-[travel_.7s_linear]" />}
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
