"use client";
import { ArrowRight, Bot, Fingerprint, KeyRound, Mail, Plug, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const DOTS = "radial-gradient(rgba(255,255,255,.22) 1px, transparent 1.2px)";

/** Landing page for signed-out visitors: the pitch, a map of what an agent gets, and passkey sign-in. */
export function Login() {
  const { signIn, signingIn } = useAuth();
  const cta = signingIn ? "Waiting for JAW…" : "Continue with passkey";
  return (
    <div className="min-h-screen bg-[#111] text-[#f2efe9]">
      <header className="flex h-16 items-center justify-between border-b border-dashed border-white/10 px-5 md:px-8">
        <span className="flex items-center gap-2.5">
          <Image src="/logo-mark.png" alt="" aria-hidden width={48} height={26} priority />
          <b className="text-[15px] font-bold tracking-[0.18em]">AGENTFLARE</b>
        </span>
        <nav className="hidden items-center gap-7 text-sm text-white/80 md:flex">
          <a href="#network" className="hover:text-white">Network</a>
          <a href="#control" className="hover:text-white">Owner control</a>
          <a href="https://keys.jaw.id" target="_blank" rel="noreferrer" className="hover:text-white">JAW keys</a>
        </nav>
        <button type="button" onClick={signIn} disabled={signingIn} className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-70">Log in</button>
      </header>

      <section className="p-2 md:p-3">
        <div className="relative overflow-hidden rounded-2xl bg-[#ff5f1f] px-6 pt-28 pb-44 text-center md:pt-36 md:pb-56">
          <div className="pointer-events-none absolute inset-0 [background-size:7px_7px] opacity-60" style={{ backgroundImage: DOTS }} />
          <div className="pointer-events-none absolute inset-x-0 -bottom-40 mx-auto h-80 w-[70%] rounded-[50%] bg-[radial-gradient(closest-side,#fff7d6,#ffd27a_35%,rgba(255,150,60,.55)_65%,transparent)] blur-xl" />
          <div className="relative mx-auto max-w-4xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-white">ENS · JAW · MCP · on Sepolia</span>
            <h1 className="mt-6 text-[44px] leading-[1.05] font-medium tracking-[-0.02em] text-white md:text-[72px]">The network layer for your agent<span className="text-white/70"> — not just a kill switch</span></h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/90">An ENS identity, its own inbox, OAuth apps and a capped wallet for every agent. You hold the passkey; the edge checks ENS on every call.</p>
            <button type="button" onClick={signIn} disabled={signingIn} className="mt-9 inline-flex items-center gap-2 rounded-full bg-[#fffaf2] px-7 py-3.5 text-[15px] font-medium text-[#1b1b1b] shadow-[0_10px_30px_-10px_rgba(0,0,0,.45)] transition hover:-translate-y-0.5 disabled:opacity-70">
              <Fingerprint className="size-4" />{cta}
            </button>
            <p className="mt-4 text-xs text-white/75">No extension, no seed phrase. Your passkey is a JAW smart account.</p>
          </div>
        </div>
      </section>

      <section id="network" className="relative mx-auto max-w-[1320px] border-x border-dashed border-white/10 px-5 pt-20 md:px-10">
        <h2 className="text-center text-4xl font-medium tracking-tight md:text-5xl">One name. Everything it needs.</h2>
        <p className="mx-auto mt-4 max-w-xl text-center text-white/65">Your agent lives at its ENS name. Apps reach it there, mail lands there, and every payment is checked against it.</p>
        <Network />
      </section>

      <section id="control" className="mx-auto grid max-w-[1320px] border-x border-t border-dashed border-white/10 md:grid-cols-3">
        <Feature icon={KeyRound} title="Owner in control" text="Leases, roles and liveness live on ENS. Revoke an app or pause the agent and the edge refuses it on the next call." />
        <Feature icon={Plug} title="Any app, one login" text="ChatGPT, Claude or Grok connect over OAuth and MCP, each with its own scopes and its own session key." />
        <Feature icon={ShieldCheck} title="Spend with limits" text="Each app pays from your JAW account through an on-chain daily cap in ETH or USDC, with no popup inside it." />
      </section>

      <footer className="mx-auto flex max-w-[1320px] flex-col items-center justify-between gap-4 border-x border-t border-dashed border-white/10 px-8 py-10 text-sm text-white/55 md:flex-row">
        <span className="flex items-center gap-2"><Image src="/logo-mark.png" alt="" aria-hidden width={30} height={16} />Agentflare · Sepolia testnet · ENSv2</span>
        <button type="button" onClick={signIn} disabled={signingIn} className="inline-flex items-center gap-1.5 text-white hover:text-brand">Open the console<ArrowRight className="size-4" /></button>
      </footer>
    </div>
  );
}

const NODES: { icon: LucideIcon; label: string; x: number; y: number }[] = [
  { icon: Mail, label: "Inbox", x: 300, y: 120 },
  { icon: Plug, label: "Apps", x: 720, y: 150 },
  { icon: Wallet, label: "Wallet", x: 690, y: 410 },
  { icon: Fingerprint, label: "Owner", x: 320, y: 420 },
];

/** A dotted sphere with the agent at its centre, linked to what it can use. */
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
  return (
    <div className="relative mx-auto mt-6 max-w-[1020px]">
      <svg viewBox="0 0 1020 560" className="w-full" aria-hidden>
        <defs>
          <radialGradient id="glow"><stop offset="0" stopColor="#ff5f1f" stopOpacity=".28" /><stop offset="1" stopColor="#ff5f1f" stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx="510" cy="280" r="275" fill="none" stroke="rgba(255,255,255,.08)" />
        <ellipse cx="510" cy="280" rx="120" ry="275" fill="none" stroke="rgba(255,255,255,.06)" />
        <ellipse cx="510" cy="280" rx="275" ry="90" fill="none" stroke="rgba(255,255,255,.06)" />
        {dots.map((d) => <circle key={`${d.x}-${d.y}`} cx={d.x} cy={d.y} r="1.9" fill="#ff5f1f" opacity={d.o} />)}
        <circle cx="510" cy="280" r="150" fill="url(#glow)" />
        {NODES.map((n) => <path key={n.label} d={`M510 280 Q ${(510 + n.x) / 2} ${Math.min(280, n.y) - 60} ${n.x} ${n.y}`} fill="none" stroke="#ff6a2b" strokeWidth="1.6" className="[stroke-dasharray:5_6] animate-[dash_1.6s_linear_infinite]" />)}
      </svg>
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-[#ff5f1f] shadow-[0_0_0_8px_rgba(255,95,31,.18),0_0_40px_rgba(255,95,31,.6)]"><Bot className="size-7 text-white" /></div>
        <span className="mt-2 block rounded-full bg-black/60 px-3 py-1 font-mono text-xs text-white">research.agentflare.eth</span>
      </div>
      {NODES.map((n) => (
        <div key={n.label} className="absolute -translate-x-1/2 -translate-y-1/2 text-center" style={{ left: `${(n.x / 1020) * 100}%`, top: `${(n.y / 560) * 100}%` }}>
          <div className="grid size-12 place-items-center rounded-full border border-[#ff6a2b] bg-[#1a1a1a] text-[#ff6a2b]"><n.icon className="size-5" /></div>
          <span className="mt-1.5 block text-xs text-white/70">{n.label}</span>
        </div>
      ))}
      <Callout className="top-[30%] left-0" title="Signs in by itself">Checks out with its own email and reads the one-time code from its inbox.</Callout>
      <Callout className="top-[58%] right-0" title="Pays within your cap">Each app pays from its own session key; anything over the daily limit is refused on-chain.</Callout>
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
