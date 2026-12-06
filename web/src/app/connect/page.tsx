"use client";
import { useSearchParams } from "next/navigation";
import { ArrowLeftRight, AtSign, Bot, ChevronRight, Eye, Fingerprint, Plus, Send, ShieldCheck, Wallet, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppMark } from "@/components/agent/brand";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/format";
import { connectInjected, sendInjected } from "@/lib/injected";
import { connect, jaw, SEPOLIA, sendCallsAndWait } from "@/lib/jaw";
import type { Hex, Tx } from "@/lib/types";

/** Sends the consent calls one transaction at a time from a browser wallet; returns the last hash. */
async function sendEach(from: Hex, calls: { to: Hex; data: Hex }[]): Promise<Hex> {
  let hash: Hex = "0x";
  for (const c of calls) hash = await sendInjected({ from, to: c.to, data: c.data });
  return hash;
}

const CONSENT_CALL_GAS = 900_000n;
/** The consent batch with the app's spend permission and its key's gas. */
const CONSENT_WITH_KEY_CALL_GAS = 1_500_000n;
const SPEND = "wallet:spend";

interface CustomCall { target: string; signature: string }
interface Policy { eth: string; usdc: string; allowEth: boolean; allowUsdc: boolean; custom: CustomCall[]; customized: boolean }
const DEFAULT_POLICY: Policy = { eth: "0.001", usdc: "5", allowEth: true, allowUsdc: true, custom: [], customized: false };
const capSet = (v: string) => Number(v) > 0;

/** The `spend` choice the consent API reads: daily caps, and the exact calls only when the owner customized them. */
function spendRequest(p: Policy) {
  const caps = { eth: capSet(p.eth) ? p.eth : "", usdc: capSet(p.usdc) ? p.usdc : "" };
  if (!p.customized) return caps;
  const calls = [
    ...(caps.eth && p.allowEth ? [{ token: "ETH" }] : []),
    ...(caps.usdc && p.allowUsdc ? [{ token: "USDC" }] : []),
    ...p.custom.filter((c) => c.target && c.signature),
  ];
  return { ...caps, calls };
}

/** Daily ETH and USDC caps for the app's own key, with the allowed calls tucked into an accordion. */
function SpendLimits({ app, policy, onChange }: { app: string; policy: Policy; onChange: (p: Policy) => void }) {
  const set = (patch: Partial<Policy>, customized = false) => onChange({ ...policy, ...patch, customized: policy.customized || customized });
  const setCustom = (i: number, patch: Partial<CustomCall>) => set({ custom: policy.custom.map((c, j) => (j === i ? { ...c, ...patch } : c)) }, true);
  return (
    <div className="grid gap-3 rounded-lg border border-brand/30 bg-brand/[0.03] p-4">
      <div className="flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-brand" />{app}&apos;s daily spend limit</div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5"><Label htmlFor="cap-eth">ETH</Label><Input id="cap-eth" inputMode="decimal" placeholder="0" value={policy.eth} onChange={(e) => set({ eth: e.target.value })} /></div>
        <div className="grid gap-1.5"><Label htmlFor="cap-usdc">USDC</Label><Input id="cap-usdc" inputMode="decimal" placeholder="0" value={policy.usdc} onChange={(e) => set({ usdc: e.target.value })} /></div>
      </div>
      <details className="group rounded-md border bg-muted/40">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-sm text-muted-foreground select-none">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />Customize the allowed calls
        </summary>
        <div className="grid gap-2 border-t px-3 py-3 text-sm">
          <label className="flex items-center gap-2"><Checkbox checked={policy.allowEth} disabled={!capSet(policy.eth)} onCheckedChange={(c) => set({ allowEth: !!c }, true)} />Send ETH to any address</label>
          <label className="flex items-center gap-2"><Checkbox checked={policy.allowUsdc} disabled={!capSet(policy.usdc)} onCheckedChange={(c) => set({ allowUsdc: !!c }, true)} />Transfer USDC to any address</label>
          {policy.custom.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input className="h-8 font-mono text-xs" placeholder="Contract 0x…" value={c.target} onChange={(e) => setCustom(i, { target: e.target.value.trim() })} />
              <Input className="h-8 font-mono text-xs" placeholder="deposit(uint256,address)" value={c.signature} onChange={(e) => setCustom(i, { signature: e.target.value })} />
              <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Remove call" onClick={() => set({ custom: policy.custom.filter((_, j) => j !== i) }, true)}><X className="size-3.5" /></Button>
            </div>
          ))}
          {policy.custom.length < 6 ? (
            <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => set({ custom: [...policy.custom, { target: "", signature: "" }] }, true)}><Plus className="size-3.5" />Add a contract call</Button>
          ) : null}
          <p className="text-xs text-muted-foreground">Any ETH or USDC a call moves still counts against the daily caps above.</p>
        </div>
      </details>
      <p className="text-xs text-muted-foreground">
        {app} gets its own session key on Sepolia, held to these caps for 30 days. The key lives only in {app}&apos;s OAuth session; Agentflare never stores it. One passkey approval sends the consent and the limits together.
      </p>
    </div>
  );
}
const SCOPE_INFO: Record<string, { icon: LucideIcon; title: string; text: string; write?: boolean }> = {
  "identity:read": { icon: Fingerprint, title: "Identity", text: "Read the agent's ENS name, email, endpoint and verified accounts." },
  "inbox:read": { icon: AtSign, title: "Read mail", text: "Read the agent's inbox and one-time codes." },
  "inbox:send": { icon: Send, title: "Send mail", text: "Send email from the agent's address.", write: true },
  "wallet:read": { icon: Eye, title: "Wallet balance", text: "See the wallet's balance, caps and payments." },
  "wallet:spend": { icon: Wallet, title: "Spend", text: "Pay from the wallet, within the daily caps you set below.", write: true },
};
const describe = (s: string) => SCOPE_INFO[s] ?? { icon: ShieldCheck, title: s.split(":")[0], text: `Access: ${s.split(":")[1] ?? "use"}`, write: !s.endsWith(":read") };

const toHex = (s: string) => `0x${[...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

/**
 * OAuth consent for an MCP client: the agent's owner signs in, then writes the app's connection and scopes to ENS.
 * With Wallet spend and a JAW passkey, the same Sepolia batch gives the app its own session key with a daily cap.
 * Served on the agent host, so the consent API (`/authorize/*`) is same-origin.
 */
export default function ConnectPage() {
  const q = useSearchParams(), id = q.get("id") ?? "", app = q.get("app") ?? "app", agent = q.get("agent") ?? "", connection = q.get("connection") ?? "";
  const all = (q.get("scopes") ?? "").split(",").filter(Boolean);
  const [scopes, setScopes] = useState(all);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState(DEFAULT_POLICY);
  const spending = scopes.includes(SPEND), hasCap = capSet(policy.eth) || capSet(policy.usdc);

  const post = async <T,>(step: string, body: object): Promise<T> => {
    const r = await fetch(`/authorize/${step}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ...body }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || j.error);
    return j;
  };

  const authorize = async (wallet: "jaw" | "browser") => {
    setBusy(true);
    try {
      const address = wallet === "jaw" ? await connect(SEPOLIA) : await connectInjected();
      const { message } = await post<{ message: string }>("start", { address, scopes });
      setStatus({ text: "Sign in with your wallet…" });
      const signature = wallet === "jaw"
        ? await jaw().request({ method: "personal_sign", params: [toHex(message), address] })
        : await (window as unknown as { ethereum: { request(a: object): Promise<unknown> } }).ethereum.request({ method: "personal_sign", params: [toHex(message), address] });
      const withKey = wallet === "jaw" && spending;
      const { calls, session, connection: conn } = await post<{ tx: Tx; calls: { to: Hex; data: Hex; value?: Hex }[]; session?: string; connection: string }>("siwe", { signature, ...(withKey && { spend: spendRequest(policy) }) });
      setStatus({ text: withKey ? `Confirm the ENS consent and ${app}'s spend limit…` : `Confirm the ENS transaction for ${conn}…` });
      const tx_hash = wallet === "jaw" ? await sendCallsAndWait(SEPOLIA, address, calls, session ? CONSENT_WITH_KEY_CALL_GAS : CONSENT_CALL_GAS) : await sendEach(address as Hex, calls);
      const { redirect } = await post<{ redirect: string }>("complete", { tx_hash, session });
      setStatus({ text: "Authorized. Returning to the app…" });
      location.href = redirect;
    } catch (e) {
      setStatus({ text: errorText(e), error: true });
      setBusy(false);
    }
  };

  const chosen = all.filter((s) => scopes.includes(s)).length;
  return (
    <main className="min-h-screen bg-background">
      <header className="flex h-14 items-center gap-2 border-b bg-card px-6">
        <Logo size={24} /><span className="text-[17px] font-bold tracking-tight">Agentflare</span>
        <span className="ml-3 hidden rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground sm:inline">Authorize an app</span>
        <div className="flex-1" />
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-3.5 text-success" />Permissions are written to ENS</span>
      </header>
      <div className="mx-auto w-full max-w-2xl px-6 py-10">
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="flex flex-col items-center gap-4 border-b bg-muted/40 px-8 pt-8 pb-6 text-center">
            <div className="flex items-center gap-3">
              <AppMark app={app} size={52} className="rounded-xl shadow-sm" />
              <span className="flex items-center gap-1 text-faint"><span className="h-px w-6 bg-border" /><ArrowLeftRight className="size-4" /><span className="h-px w-6 bg-border" /></span>
              <span className="grid size-[52px] place-items-center rounded-xl bg-brand/10 ring-1 ring-brand/25"><Bot className="size-6 text-brand" /></span>
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">{app} wants to act as <span className="text-brand">{agent || "your agent"}</span></h1>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
                Approving registers <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12.5px] text-foreground">{connection || `app.${agent}`}</code> on ENS with the permissions below. Revoke it any time from the console.
              </p>
            </div>
          </div>
          <div className="grid gap-4 p-6">
            <details open className="group rounded-lg border">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 select-none">
                <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
                <span className="text-sm font-semibold">Permissions</span>
                <span className="rounded-full bg-muted px-2 py-px text-xs font-semibold text-muted-foreground tabular-nums">{chosen} of {all.length}</span>
                <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">Untick anything {app} shouldn&apos;t have</span>
              </summary>
              <div className="grid gap-2 border-t p-3 sm:grid-cols-2">
                {all.map((s) => {
                  const d = describe(s), on = scopes.includes(s);
                  return (
                    <label key={s} className={cn("flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors", on ? "border-primary/40 bg-accent/40" : "hover:bg-muted/50")}>
                      <Checkbox className="mt-0.5" checked={on} onCheckedChange={(c) => setScopes(c ? [...scopes, s] : scopes.filter((x) => x !== s))} />
                      <d.icon className={cn("mt-0.5 size-4 shrink-0", d.write ? "text-brand" : "text-muted-foreground")} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-sm font-medium">{d.title}<code className="text-[11px] font-normal text-muted-foreground">{s}</code></span>
                        <span className="block text-xs text-muted-foreground">{d.text}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </details>
            {spending ? <SpendLimits app={app} policy={policy} onChange={setPolicy} /> : null}
            <Button size="lg" className="h-11" disabled={busy || !scopes.length || !id || (spending && !hasCap)} onClick={() => authorize("jaw")}><Fingerprint className="size-4" />Approve with passkey</Button>
            <Button variant="link" size="sm" className="-mt-2" disabled={busy || !scopes.length || !id} onClick={() => authorize("browser")}>Use a browser wallet instead</Button>
            {status ? <p className={`rounded-md px-3 py-2 text-center text-sm break-all ${status.error ? "bg-destructive-bg text-destructive" : "bg-muted text-muted-foreground"}`}>{status.text}</p> : null}
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Agentflare checks these permissions on ENS for every call {app} makes. Switching the agent off refuses every app at once.</p>
      </div>
    </main>
  );
}
