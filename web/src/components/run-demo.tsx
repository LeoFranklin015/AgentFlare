import { ArrowRight, Check, Loader2, Lock, Shirt } from "lucide-react";
import Image from "next/image";
import { DEMO_EMAIL } from "@/lib/landing";
import { cn } from "@/lib/utils";

/** Number of animation steps in one loop of the demo run, including the hold at the end. */
export const RUN_STEPS = 17;
const EMAIL = DEMO_EMAIL;
const PAY_TO = "0xE082…06c0";

type Entry = { at: number; done?: number; kind: "user" | "agent" | "note" | "tool"; text: string; result?: string };
const ENTRIES: Entry[] = [
  { at: 0, kind: "user", text: "Buy the Agentflare Hoodie for me: agentflare-demo-shop.myshopify.com" },
  { at: 1, kind: "agent", text: "On it. I'll check out with my own email and pay from my wallet." },
  { at: 2, kind: "note", text: "Opened the store · Agentflare Hoodie, $4.99" },
  { at: 3, done: 4, kind: "tool", text: "identity_whoami()", result: EMAIL },
  { at: 5, kind: "note", text: "Signing in with shopper.agentflare@agents…" },
  { at: 6, done: 7, kind: "tool", text: 'inbox_wait_for_otp({ from: "shopify" })', result: "code 482913" },
  { at: 8, kind: "note", text: "Entered code 482913 · signed in" },
  { at: 9, kind: "note", text: `Checkout asks 4.99 USDC to ${PAY_TO} on Sepolia` },
  { at: 10, done: 11, kind: "tool", text: `wallet_send({ amount_usd: 4.99, token: "USDC", to: "${PAY_TO}" })`, result: "confirmed · 4.99 of 5 USDC used today" },
  { at: 12, kind: "note", text: "Order #1007 confirmed" },
  { at: 13, kind: "agent", text: "Done. Order #1007 is paid, and the receipt is in my inbox." },
];

/** A recorded-style replay of an agent buying from a Shopify store: the chat with its tool calls beside the checkout it drives. */
export function RunDemo({ step }: { step: number }) {
  return (
    <div className="relative mx-auto mt-12 max-w-5xl overflow-hidden rounded-2xl bg-[#161210] text-left ring-1 ring-white/20 shadow-[0_30px_80px_-20px_rgba(0,0,0,.6)]">
      <div className="flex h-10 items-center gap-2 border-b border-white/10 px-4">
        <span className="size-2.5 rounded-full bg-white/20" /><span className="size-2.5 rounded-full bg-white/20" /><span className="size-2.5 rounded-full bg-white/20" />
        <span className="mx-auto flex min-w-0 items-center gap-2 truncate text-xs text-white/60">
          <Image src="/brands/openai.svg" alt="" aria-hidden width={12} height={12} />ChatGPT · Agentflare connector
        </span>
        <span className="hidden items-center gap-1.5 font-mono text-[10px] tracking-wider text-[#ff7a3d] uppercase sm:flex"><span className="size-1.5 animate-pulse rounded-full bg-[#ff7a3d]" />live run</span>
      </div>
      <div className="grid md:grid-cols-[0.95fr_1.05fr]">
        <Chat step={step} />
        <Checkout step={step} />
      </div>
    </div>
  );
}

function Chat({ step }: { step: number }) {
  return (
    <div className="flex h-[340px] flex-col justify-end gap-2 overflow-hidden md:h-[400px] border-white/10 p-4 md:border-r">
      {ENTRIES.filter((e) => step >= e.at).map((e) => (
        <div key={e.at} className="animate-in fade-in slide-in-from-bottom-2 duration-300">
          {e.kind === "user" && <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-white/10 px-3.5 py-2 text-[13px] text-white">{e.text}</p>}
          {e.kind === "note" && <p className="flex items-center gap-2 font-mono text-[11.5px] text-white/55"><ArrowRight className="size-3 shrink-0 text-[#ff7a3d]" />{e.text}</p>}
          {e.kind === "agent" && <p className="max-w-[90%] text-[13px] leading-relaxed text-white/85">{e.text}</p>}
          {e.kind === "tool" && (
            <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-[11.5px]">
              <div className="flex items-center gap-2 text-[#ffb27a]">
                {e.done !== undefined && step >= e.done ? <Check className="size-3 shrink-0 text-[#3ddc84]" strokeWidth={3} /> : <Loader2 className="size-3 shrink-0 animate-spin" />}
                <span className="truncate">{e.text}</span>
              </div>
              {e.done !== undefined && step >= e.done && <div className="mt-1 truncate pl-5 text-white/60">→ {e.result}</div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Checkout({ step }: { step: number }) {
  const path = step < 4 ? "/products/agentflare-hoodie" : step < 12 ? "/checkouts/cn/hWNJ…" : "/checkouts/cn/hWNJ…/thank-you";
  return (
    <div className="hidden h-[400px] flex-col bg-[#f6f5f3] text-[#1b1b1b] md:flex">
      <div className="flex items-center gap-2 border-b border-black/10 bg-white px-3 py-2">
        <span className="flex flex-1 items-center gap-1.5 truncate rounded-md bg-black/5 px-2.5 py-1 font-mono text-[11px] text-black/60">
          <Lock className="size-3" />agentflare-demo-shop.myshopify.com{path}
        </span>
        <Image src="/brands/shopify-green.svg" alt="Shopify" width={16} height={16} />
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <div key={stage(step)} className="w-full max-w-sm animate-in fade-in duration-300">
          {step < 4 && <Product pressed={step === 3} />}
          {step >= 4 && step < 9 && <Contact step={step} />}
          {step >= 9 && step < 12 && <Payment paid={step >= 11} />}
          {step >= 12 && <Confirmed />}
        </div>
      </div>
    </div>
  );
}

const stage = (step: number) => (step < 4 ? 0 : step < 9 ? 1 : step < 12 ? 2 : 3);

function Product({ pressed }: { pressed: boolean }) {
  return (
    <div className="flex gap-4">
      <span className="grid size-28 shrink-0 place-items-center rounded-xl bg-[#ff5f1f]"><Shirt className="size-12 text-white" /></span>
      <div className="flex flex-col">
        <b className="text-lg font-semibold">Agentflare Hoodie</b>
        <span className="text-sm text-black/60">$4.99</span>
        <span className={cn("mt-auto rounded-lg px-4 py-2 text-center text-sm font-medium text-white transition", pressed ? "scale-95 bg-black/70" : "bg-black")}>Buy it now</span>
      </div>
    </div>
  );
}

function Contact({ step }: { step: number }) {
  const email = step === 4 ? EMAIL.slice(0, 14) : EMAIL;
  return (
    <div className="space-y-3">
      <b className="text-sm font-semibold">Contact</b>
      <Field label="Email" value={email} typing={step === 4} />
      {step >= 5 && <p className="text-xs text-black/55">We sent a code to your email.</p>}
      {step >= 5 && <Field label="Verification code" value={step >= 7 ? "482913" : ""} typing={step === 5 || step === 6} mono />}
      {step >= 8 && <p className="flex items-center gap-1.5 text-xs text-[#1a8f4c]"><Check className="size-3.5" strokeWidth={3} />Signed in</p>}
    </div>
  );
}

function Field({ label, value, typing, mono }: { label: string; value: string; typing?: boolean; mono?: boolean }) {
  return (
    <div className="rounded-lg border border-black/15 bg-white px-3 py-2">
      <span className="block text-[10px] text-black/50">{label}</span>
      <span className={cn("block truncate text-[13px]", mono && "font-mono tracking-[0.3em]")}>{value}{typing && <span className="ml-px inline-block h-3.5 w-px translate-y-0.5 animate-pulse bg-black" />}</span>
    </div>
  );
}

function Payment({ paid }: { paid: boolean }) {
  return (
    <div className="space-y-3">
      <b className="text-sm font-semibold">Payment · Pay with crypto</b>
      <div className="rounded-lg border border-black/15 bg-white p-3 text-[13px]">
        <div className="flex justify-between"><span className="text-black/55">Send</span><b>4.99 USDC</b></div>
        <div className="mt-1 flex justify-between"><span className="text-black/55">To</span><span className="font-mono">{PAY_TO}</span></div>
        <div className="mt-1 flex justify-between"><span className="text-black/55">Network</span><span>Sepolia</span></div>
      </div>
      <p className={cn("flex items-center gap-2 text-xs", paid ? "text-[#1a8f4c]" : "text-black/55")}>
        {paid ? <Check className="size-3.5" strokeWidth={3} /> : <Loader2 className="size-3.5 animate-spin" />}{paid ? "Payment received" : "Waiting for payment"}
      </p>
    </div>
  );
}

function Confirmed() {
  return (
    <div className="text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-[#1a8f4c]"><Check className="size-6 text-white" strokeWidth={3} /></span>
      <b className="mt-3 block text-lg font-semibold">Order #1007 confirmed</b>
      <p className="mt-1 text-xs text-black/55">Receipt sent to {EMAIL}</p>
    </div>
  );
}
