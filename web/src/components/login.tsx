"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Fingerprint, Inbox, KeyRound, Mail, Power, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const GRID = "linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px)";

/** Landing page for signed-out visitors: the pitch, a live agent session, the request path, and passkey sign-in. */
export function Login() {
  const { signIn, signingIn } = useAuth();
  return (
    <div className="min-h-screen bg-[#0b0b0c] text-[#ededed]">
      <header className="sticky top-0 z-20 border-b border-white/[.07] bg-[#0b0b0c]/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <span className="flex items-center gap-2.5">
            <Image src="/logo-mark.png" alt="" aria-hidden width={44} height={24} priority />
            <b className="text-[16px] font-semibold tracking-tight">Agentflare</b>
          </span>
          <nav className="hidden items-center gap-7 text-sm text-white/60 md:flex">
            <a href="#path" className="hover:text-white">How it works</a>
            <a href="#control" className="hover:text-white">Owner control</a>
            <a href="https://keys.jaw.id" target="_blank" rel="noreferrer" className="hover:text-white">JAW keys</a>
          </nav>
          <button type="button" onClick={signIn} disabled={signingIn} className="rounded-lg border border-white/15 px-3.5 py-1.5 text-sm hover:bg-white/5 disabled:opacity-60">Sign in</button>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" style={{ backgroundImage: GRID }} />
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-brand/20 blur-[120px]" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pt-20 pb-24 md:pt-28 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.03] px-3 py-1 text-xs text-white/70">
              <span className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400" />Live on Sepolia · ENSv2
            </span>
            <h1 className="mt-6 text-[44px] leading-[1.04] font-semibold tracking-[-0.035em] md:text-[64px]">
              The network layer<br />for your agent.
            </h1>
            <p className="mt-3 text-2xl font-medium tracking-tight text-white/40 md:text-3xl">Not just a kill switch.</p>
            <p className="mt-6 max-w-lg text-[17px] leading-relaxed text-white/60">
              Give an agent an ENS name, its own inbox, OAuth apps and a wallet with daily caps. It acts on its own; you keep the passkey and can cut it off in one block.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <button type="button" onClick={signIn} disabled={signingIn} className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-3 text-[15px] font-medium text-black shadow-[0_8px_30px_-8px] shadow-brand/60 transition hover:brightness-110 disabled:opacity-70">
                <Fingerprint className="size-4" />{signingIn ? "Waiting for JAW…" : "Continue with passkey"}
              </button>
              <a href="#path" className="inline-flex items-center gap-1.5 rounded-lg px-4 py-3 text-[15px] text-white/70 hover:text-white">How it works<ArrowRight className="size-4" /></a>
            </div>
            <p className="mt-5 text-xs text-white/40">No extension or seed phrase. Your passkey is a JAW smart account.</p>
          </div>
          <Session />
        </div>
      </section>

      <section id="path" className="border-t border-white/[.07]">
        <div className="mx-auto max-w-6xl px-5 py-24">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight md:text-[40px] md:leading-tight">Every call goes through the edge. The edge reads ENS.</h2>
          <p className="mt-4 max-w-2xl text-white/55">Apps never hold the agent. They hold a scoped token, and Agentflare checks the agent&apos;s on-chain status, the app&apos;s lease and its caps before anything runs.</p>
          <Path />
        </div>
      </section>

      <section id="control" className="border-t border-white/[.07]">
        <div className="mx-auto grid max-w-6xl gap-px overflow-hidden px-5 py-24 md:grid-cols-2 lg:grid-cols-4">
          <Feature icon={KeyRound} title="Named on ENS" text="Each agent is a subname with its own records, resolver and roles. Apps are subnames of the agent." />
          <Feature icon={Mail} title="Its own inbox" text="name@agents domain mail, so it can sign up, receive receipts and read one-time codes." />
          <Feature icon={Wallet} title="Capped wallet" text="Each app pays through its own JAW session key with an on-chain daily cap in ETH or USDC." />
          <Feature icon={Power} title="Owner control" text="Leases, liveness and revocation live on-chain. Pause the agent and every app stops on the next call." />
        </div>
      </section>

      <section className="border-t border-white/[.07]">
        <div className="relative mx-auto max-w-6xl overflow-hidden px-5 py-20 text-center">
          <div className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto h-40 w-2/3 rounded-full bg-brand/15 blur-[90px]" />
          <h2 className="relative text-3xl font-semibold tracking-tight md:text-4xl">Give your agent a name.</h2>
          <button type="button" onClick={signIn} disabled={signingIn} className="relative mt-7 inline-flex items-center gap-2 rounded-lg bg-white px-5 py-3 text-[15px] font-medium text-black hover:bg-white/90 disabled:opacity-70">
            <Fingerprint className="size-4" />Open the console
          </button>
        </div>
      </section>

      <footer className="border-t border-white/[.07]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-8 text-sm text-white/40">
          <span className="flex items-center gap-2"><Image src="/logo-mark.png" alt="" aria-hidden width={30} height={16} />Agentflare</span>
          <span>ENS · JAW · MCP</span>
        </div>
      </footer>
    </div>
  );
}

type Line = { kind: "user" | "edge" | "tool" | "ok"; text: string; out?: string };
const SCRIPT: Line[] = [
  { kind: "user", text: "Buy the hoodie at demo-shop.store for me" },
  { kind: "edge", text: "research.agentflare.eth · status active · lease ok" },
  { kind: "tool", text: "identity_whoami", out: "research.agentflare@agents.leofranklin.me" },
  { kind: "tool", text: "inbox_wait_for_otp", out: "code 482913 from shop" },
  { kind: "tool", text: 'wallet_send { amount_usd: 4.99, token: "USDC" }', out: "0x5f3c… confirmed" },
  { kind: "ok", text: "Order #1042 paid · 4.99 of 5.00 USDC used today" },
];

/** A looping MCP session: what an agent does after it is asked to buy something. */
function Session() {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setShown((n) => (n > SCRIPT.length + 2 ? 0 : n + 1)), shown === 0 ? 500 : 1100);
    return () => clearTimeout(t);
  }, [shown]);
  return (
    <div className="relative">
      <div className="absolute -inset-px rounded-2xl bg-gradient-to-b from-brand/50 via-white/10 to-transparent" />
      <div className="relative overflow-hidden rounded-2xl bg-[#111113] shadow-2xl shadow-black/60">
        <div className="flex items-center gap-2 border-b border-white/[.07] px-4 py-3">
          <span className="size-2.5 rounded-full bg-white/15" /><span className="size-2.5 rounded-full bg-white/15" /><span className="size-2.5 rounded-full bg-white/15" />
          <span className="ml-3 font-mono text-xs text-white/45">research--agentflare/mcp</span>
          <span className="ml-auto rounded bg-brand/15 px-1.5 py-0.5 font-mono text-[10px] text-brand">wallet:spend</span>
        </div>
        <div className="min-h-[340px] space-y-3.5 p-5 font-mono text-[13px] leading-relaxed">
          {SCRIPT.slice(0, Math.min(shown, SCRIPT.length)).map((l, i) => <SessionLine key={i} line={l} />)}
          {shown < SCRIPT.length && <span className="inline-block h-4 w-2 animate-pulse bg-brand/80" />}
        </div>
      </div>
    </div>
  );
}

function SessionLine({ line }: { line: Line }) {
  const base = "animate-in fade-in slide-in-from-bottom-1 duration-300";
  if (line.kind === "user") return <div className={cn(base, "text-white")}><span className="text-white/35">you › </span>{line.text}</div>;
  if (line.kind === "edge") return <div className={cn(base, "flex items-center gap-2 text-emerald-400/90")}><ShieldCheck className="size-3.5 shrink-0" />{line.text}</div>;
  if (line.kind === "ok") return <div className={cn(base, "flex items-center gap-2 rounded-md border border-brand/30 bg-brand/10 px-3 py-2 text-brand")}><Check className="size-3.5 shrink-0" />{line.text}</div>;
  return (
    <div className={base}>
      <span className="text-brand">→ </span><span className="text-white/85">{line.text}</span>
      <div className="pl-4 break-all text-white/40">{line.out}</div>
    </div>
  );
}

const APPS = ["ChatGPT", "Claude", "Grok"];
const CHECKS = ["ENS status is active", "App lease not expired", "Scope covers the tool", "Spend under today's cap"];
const GETS: { icon: LucideIcon; label: string; sub: string }[] = [
  { icon: KeyRound, label: "Identity", sub: "research.agentflare.eth" },
  { icon: Inbox, label: "Inbox", sub: "mail and one-time codes" },
  { icon: Wallet, label: "Wallet", sub: "JAW session key, capped" },
];

/** Apps on the left, the Agentflare edge in the middle, what the agent can use on the right. */
function Path() {
  return (
    <div className="mt-14 grid items-stretch gap-4 lg:grid-cols-[1fr_auto_1.2fr_auto_1fr]">
      <Column title="Apps · OAuth + MCP">
        {APPS.map((a) => <Chip key={a}>{a}<span className="ml-auto font-mono text-[11px] text-white/35">{a.toLowerCase()}.research…</span></Chip>)}
      </Column>
      <Wire />
      <div className="relative rounded-xl border border-brand/40 bg-gradient-to-b from-brand/[.12] to-transparent p-5">
        <div className="flex items-center gap-2.5">
          <Image src="/logo-mark.png" alt="" aria-hidden width={34} height={18} />
          <b className="font-semibold">Agentflare edge</b>
          <span className="ml-auto font-mono text-[11px] text-white/40">every call</span>
        </div>
        <ul className="mt-5 space-y-2.5">
          {CHECKS.map((c) => <li key={c} className="flex items-center gap-2.5 text-sm text-white/80"><span className="grid size-5 place-items-center rounded-full bg-brand/20 text-brand"><Check className="size-3" /></span>{c}</li>)}
        </ul>
        <p className="mt-5 border-t border-white/10 pt-4 text-xs text-white/45">Any check fails, the call is refused. No restart, no key rotation.</p>
      </div>
      <Wire />
      <Column title="The agent gets">
        {GETS.map((g) => <Chip key={g.label}><g.icon className="size-4 text-brand" /><span>{g.label}</span><span className="ml-auto truncate text-xs text-white/40">{g.sub}</span></Chip>)}
      </Column>
    </div>
  );
}

function Wire() {
  return (
    <svg aria-hidden className="mx-auto h-10 w-6 self-center lg:h-6 lg:w-14" viewBox="0 0 56 24" preserveAspectRatio="none">
      <path d="M0 12 H56" className="hidden lg:block [stroke-dasharray:5_6] animate-[dash_1.4s_linear_infinite]" stroke="#f6821f" strokeWidth="1.5" fill="none" />
      <path d="M28 0 V24" className="lg:hidden [stroke-dasharray:5_6] animate-[dash_1.4s_linear_infinite]" stroke="#f6821f" strokeWidth="3" fill="none" />
    </svg>
  );
}

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/[.08] bg-white/[.02] p-5">
      <Eyebrow>{title}</Eyebrow>
      <div className="mt-4 space-y-2.5">{children}</div>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-2.5 rounded-lg border border-white/[.08] bg-[#121214] px-3 py-2.5 text-sm">{children}</div>;
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-[11px] tracking-[0.14em] text-brand uppercase">{children}</span>;
}

function Feature({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="border-l border-white/[.07] px-6 py-2 first:border-l-0 max-md:border-l-0 max-md:py-6">
      <Icon className="size-5 text-brand" strokeWidth={1.75} />
      <h3 className="mt-4 font-medium">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-white/50">{text}</p>
    </div>
  );
}
