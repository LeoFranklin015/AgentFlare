"use client";
import { useRouter } from "next/navigation";
import { Check, Circle, Loader2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errorText, short } from "@/lib/format";
import { BatchUnsupported, canBatch, connectOwnerWallet, sendBatch, sendInjected } from "@/lib/injected";
import { ETHERSCAN } from "@/lib/jaw";
import { href } from "@/lib/routes";
import type { Hex, Inspect, Tx } from "@/lib/types";
import { useZones } from "@/lib/zones";
import { KeyValues } from "./shared/bits";

type Step = { kind: "name" } | { kind: "review"; info: Inspect; wallet?: Hex };
type StageState = "pending" | "wallet" | "confirming" | "saving" | "done" | "failed";
interface Stage { label: string; state: StageState; hash?: Hex }
interface Progress { stages: Stage[]; batched: boolean }

const STAGE_NOTE: Partial<Record<StageState, string>> = { wallet: "Approve in your wallet", confirming: "Confirming on Sepolia", saving: "Saving to your account", failed: "Failed" };

function StageIcon({ state }: { state: StageState }) {
  if (state === "done") return <span className="grid size-5 place-items-center rounded-full bg-emerald-500 text-white"><Check className="size-3" strokeWidth={3} /></span>;
  if (state === "failed") return <span className="grid size-5 place-items-center rounded-full bg-destructive text-white"><X className="size-3" strokeWidth={3} /></span>;
  if (state === "pending") return <Circle className="size-5 text-muted-foreground/40" />;
  return <Loader2 className="size-5 animate-spin text-primary" />;
}

/** Live checklist of the owner wallet's setup transactions and the final import. */
function TxProgress({ progress }: { progress: Progress }) {
  const done = progress.stages.filter((s) => s.state === "done").length;
  return (
    <div className="rounded-lg border">
      <div className="flex items-center justify-between border-b px-4 py-2.5 text-xs text-muted-foreground">
        <span>{progress.batched ? "One transaction, batched by your wallet" : `${progress.stages.length - 1} transaction${progress.stages.length > 2 ? "s" : ""}, one after another`}</span>
        <span className="font-mono">{done}/{progress.stages.length}</span>
      </div>
      <div className="h-0.5 bg-muted"><div className="h-full bg-primary transition-all duration-500" style={{ width: `${(done / progress.stages.length) * 100}%` }} /></div>
      <ol className="grid gap-3 p-4">
        {progress.stages.map((s, i) => (
          <li key={i} className="flex items-start gap-3">
            <StageIcon state={s.state} />
            <div className="min-w-0 flex-1">
              <div className={`text-sm ${s.state === "pending" ? "text-muted-foreground" : ""}`}>{s.label}</div>
              {(STAGE_NOTE[s.state] || s.hash) && (
                <div className="flex gap-2 text-xs text-muted-foreground">
                  {STAGE_NOTE[s.state] && <span>{STAGE_NOTE[s.state]}</span>}
                  {s.hash && <a className="font-mono underline" target="_blank" rel="noreferrer" href={`${ETHERSCAN}/tx/${s.hash}`}>{short(s.hash)}</a>}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Imports an ENSv2 name. If the JAW account already owns or operates it, it is added directly. If another wallet
 * owns it (e.g. MetaMask), that wallet grants the JAW account the operator roles, first giving the name a subname
 * registry if it has none, and the name is added after.
 */
export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { address } = useAuth(), { refresh } = useZones(), router = useRouter();
  const [name, setName] = useState("");
  const [step, setStep] = useState<Step>({ kind: "name" });
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);

  const reset = (o: boolean) => { onOpenChange(o); if (!o) { setStep({ kind: "name" }); setName(""); setBusy(null); setProgress(null); } };
  const run = async (what: string, f: () => Promise<void>) => {
    setBusy(what);
    try { await f(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  };
  const inspect = (as?: Hex) => run("Checking…", async () => {
    const n = name.trim().toLowerCase().replace(/\.eth$/, "") + ".eth";
    setStep({ kind: "review", info: await api<Inspect>("/api/zones/inspect", { body: { name: n, as } }), wallet: as });
  });
  const add = async (n: string) => {
    await api("/api/zones", { body: { name: n } });
    await refresh();
    toast.success(`${n} added`);
    reset(false);
    router.push(href.zone(n));
  };

  const connect = (info: Inspect) => run("Connecting…", async () => {
    const wallet = await connectOwnerWallet();
    if (wallet.toLowerCase() !== info.owner.toLowerCase()) throw new Error(`That wallet is ${short(wallet)}, but ${info.name} is owned by ${short(info.owner)}`);
    await inspect(wallet);
  });
  const delegate = (info: Inspect, owner: Hex) => run("Working…", async () => {
    const { txs } = await api<{ txs: Tx[] }>("/api/zones/operator", { body: { name: info.name, owner } });
    let batched = txs.length > 1 && (await canBatch(owner));
    let stages: Stage[] = [...txs.map((t) => ({ label: t.label ?? "Transaction", state: "pending" as StageState })), { label: `Add ${info.name} to your account`, state: "pending" }];
    const update = (idx: number[], patch: Partial<Stage>) => { stages = stages.map((s, i) => (idx.includes(i) ? { ...s, ...patch } : s)); setProgress({ stages, batched }); };
    const txIdx = txs.map((_, i) => i);
    let current = txIdx;
    try {
      if (batched) {
        update(txIdx, { state: "wallet" });
        try {
          const hash = await sendBatch(owner, txs, () => update(txIdx, { state: "confirming" }));
          update(txIdx, { state: "done", hash });
        } catch (e) {
          if (!(e instanceof BatchUnsupported)) throw e;
          batched = false;
          update(txIdx, { state: "pending" });
        }
      }
      if (!batched) {
        for (const i of txIdx) {
          current = [i];
          update([i], { state: "wallet" });
          const hash = await sendInjected(txs[i], (h) => update([i], { state: "confirming", hash: h }));
          update([i], { state: "done", hash });
        }
      }
      current = [txs.length];
      update(current, { state: "saving" });
      await add(info.name);
    } catch (e) {
      update(current, { state: "failed" });
      throw e;
    }
  });

  const review = step.kind === "review" ? step : null, info = review?.info;
  const mine = !!info && (info.imported || info.operator || (info.owned && !review?.wallet));

  return (
    // While a wallet step runs, Reown's modal sits outside this dialog: drop the focus trap and ignore outside clicks
    // and Escape so using it does not close the dialog.
    <Dialog open={open} onOpenChange={reset} modal={!busy}>
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => busy && e.preventDefault()} onEscapeKeyDown={(e) => busy && e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Add an ENS name</DialogTitle>
          <DialogDescription>Bring a name you own on ENSv2 (Sepolia). Agentflare creates agents under it with your passkey account as operator.</DialogDescription>
        </DialogHeader>
        {!info ? (
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); inspect(); }}>
            <Label htmlFor="import-name">Name</Label>
            <Input id="import-name" autoFocus placeholder="example.eth" value={name} onChange={(e) => setName(e.target.value)} />
            <DialogFooter className="mt-2"><Button type="submit" disabled={!name.trim() || !!busy}>{busy ?? "Continue"}</Button></DialogFooter>
          </form>
        ) : (
          <div className="grid gap-4">
            <KeyValues rows={[["Name", info.name], ["Owner", info.owner, info.owner], ["Registry", info.subregistry], ["Expires", info.expiry ? new Date(info.expiry * 1000).toLocaleDateString() : "—"]]} />
            {progress ? (
              <TxProgress progress={progress} />
            ) : mine ? (
              <Alert><AlertDescription>{info.imported ? "This name is already in your account." : `Your passkey account ${info.owned ? "owns" : "operates"} this name.`}</AlertDescription></Alert>
            ) : review?.wallet && info.owned ? (
              <Alert><AlertDescription>
                {!info.can_delegate
                  ? `${short(review.wallet)} owns ${info.name} but cannot grant roles on it: it lacks admin roles on the name's registry.`
                  : info.subregistry
                    ? `${short(review.wallet)} owns ${info.name}. It will grant your passkey account ${short(address)} the roles to create and manage agents under the name. Ownership stays with ${short(review.wallet)}.`
                    : `${info.name} has no subname registry yet. ${short(review.wallet)} will deploy one with your passkey account ${short(address)} allowed to create agents, then point the name at it: one transaction if your wallet batches calls, otherwise three. Ownership stays with ${short(review.wallet)}.`}
              </AlertDescription></Alert>
            ) : (
              <Alert><AlertDescription>{info.name} is owned by {short(info.owner)}. Connect that wallet to delegate it to your passkey account.</AlertDescription></Alert>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={!!busy} onClick={() => { setProgress(null); setStep({ kind: "name" }); }}>Back</Button>
              {mine ? (
                <Button disabled={!!busy || info.imported} onClick={() => run("Adding…", () => add(info.name))}>{busy ?? "Add name"}</Button>
              ) : review?.wallet && info.owned ? (
                <Button disabled={!!busy || !info.can_delegate} onClick={() => delegate(info, review.wallet!)}>{busy ? <><Loader2 className="size-4 animate-spin" />Working…</> : progress ? "Try again" : (info.subregistry ? "Grant roles and add" : "Set up and add")}</Button>
              ) : (
                <Button disabled={!!busy} onClick={() => connect(info)}>{busy ?? "Connect owner wallet"}</Button>
              )}
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
