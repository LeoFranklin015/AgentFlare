"use client";
import { useSearchParams } from "next/navigation";
import { ChevronRight, Plus, X } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Verdict } from "@/components/shared/bits";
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
    <div className="grid gap-3 rounded-lg border p-4">
      <div className="text-sm font-medium">{app}&apos;s daily spend limit</div>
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

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground"><Logo size={20} />Agentflare</div>
          <CardTitle>Authorize {app} to act as {agent}</CardTitle>
          <CardDescription>Approving writes these permissions to ENS at <code className="rounded bg-muted px-1">{connection}</code>. Revoke them any time from the console.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="overflow-hidden rounded-lg border">
            <div className="flex justify-between border-b bg-muted px-4 py-2 text-xs font-semibold text-muted-foreground"><span>Permission</span><span>Access</span></div>
            {all.map((s) => {
              const [resource, access = "use"] = s.split(":");
              return (
                <label key={s} className="flex cursor-pointer items-center gap-3 border-b border-border-soft px-4 py-2.5 last:border-b-0 hover:bg-[#fafafa]">
                  <Checkbox checked={scopes.includes(s)} onCheckedChange={(c) => setScopes(c ? [...scopes, s] : scopes.filter((x) => x !== s))} />
                  <span className="flex-1 text-sm font-medium capitalize">{resource}</span>
                  <Verdict ok={access === "read" ? undefined : true}>{access[0].toUpperCase() + access.slice(1)}</Verdict>
                </label>
              );
            })}
          </div>
          {spending ? <SpendLimits app={app} policy={policy} onChange={setPolicy} /> : null}
          <Button disabled={busy || !scopes.length || !id || (spending && !hasCap)} onClick={() => authorize("jaw")}>Approve with passkey</Button>
          <Button variant="link" size="sm" disabled={busy || !scopes.length || !id} onClick={() => authorize("browser")}>Use a browser wallet instead</Button>
          {status ? <p className={`text-sm break-all ${status.error ? "text-destructive" : "text-muted-foreground"}`}>{status.text}</p> : null}
        </CardContent>
      </Card>
    </main>
  );
}
