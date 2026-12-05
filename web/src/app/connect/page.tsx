"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Verdict } from "@/components/shared/bits";
import { errorText } from "@/lib/format";
import { connectInjected, sendInjected } from "@/lib/injected";
import { connect, jaw, SEPOLIA, sendCallsAndWait } from "@/lib/jaw";
import type { Hex, Tx } from "@/lib/types";

const CONSENT_CALL_GAS = 900_000n;
const toHex = (s: string) => `0x${[...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

/**
 * OAuth consent for an MCP client: the agent's owner signs in, then writes the app's connection and scopes to ENS.
 * Served on the agent host, so the consent API (`/authorize/*`) is same-origin.
 */
export default function ConnectPage() {
  const q = useSearchParams(), id = q.get("id") ?? "", app = q.get("app") ?? "app", agent = q.get("agent") ?? "", connection = q.get("connection") ?? "";
  const all = (q.get("scopes") ?? "").split(",").filter(Boolean);
  const [scopes, setScopes] = useState(all);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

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
      const { tx, connection: conn } = await post<{ tx: Tx; connection: string }>("siwe", { signature });
      setStatus({ text: `Confirm the ENS transaction for ${conn}…` });
      const tx_hash = wallet === "jaw" ? await sendCallsAndWait(SEPOLIA, address, [{ to: tx.to, data: tx.data }], CONSENT_CALL_GAS) : await sendInjected({ ...tx, from: address as Hex });
      const { redirect } = await post<{ redirect: string }>("complete", { tx_hash });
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
          <Button disabled={busy || !scopes.length || !id} onClick={() => authorize("jaw")}>Approve with passkey</Button>
          <Button variant="link" size="sm" disabled={busy || !scopes.length || !id} onClick={() => authorize("browser")}>Use a browser wallet instead</Button>
          {status ? <p className={`text-sm break-all ${status.error ? "text-destructive" : "text-muted-foreground"}`}>{status.text}</p> : null}
        </CardContent>
      </Card>
    </main>
  );
}
