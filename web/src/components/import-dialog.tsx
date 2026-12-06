"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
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
import { canBatch, connectInjected, sendBatch, sendInjected, useWallets, type WalletOption } from "@/lib/injected";
import { href } from "@/lib/routes";
import type { Hex, Inspect, Tx } from "@/lib/types";
import { useZones } from "@/lib/zones";
import { KeyValues } from "./shared/bits";

type Step = { kind: "name" } | { kind: "review"; info: Inspect; wallet?: Hex };

/**
 * Imports an ENSv2 name. If the JAW account already owns or operates it, it is added directly. If another wallet
 * owns it (e.g. MetaMask), that wallet grants the JAW account the operator roles, first giving the name a subname
 * registry if it has none, and the name is added after.
 */
export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { address } = useAuth(), { refresh } = useZones(), router = useRouter(), wallets = useWallets();
  const [name, setName] = useState("");
  const [step, setStep] = useState<Step>({ kind: "name" });
  const [busy, setBusy] = useState<string | null>(null);

  const reset = (o: boolean) => { onOpenChange(o); if (!o) { setStep({ kind: "name" }); setName(""); setBusy(null); } };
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

  const connect = (info: Inspect, w?: WalletOption) => run("Connecting…", async () => {
    const wallet = await connectInjected(w);
    if (wallet.toLowerCase() !== info.owner.toLowerCase()) throw new Error(`That wallet is ${short(wallet)}, but ${info.name} is owned by ${short(info.owner)}`);
    await inspect(wallet);
  });
  const delegate = (info: Inspect, owner: Hex) => run("Approve in your wallet…", async () => {
    const { txs } = await api<{ txs: Tx[] }>("/api/zones/operator", { body: { name: info.name, owner } });
    if (txs.length > 1 && (await canBatch(owner))) {
      setBusy("Approve one transaction in your wallet…");
      await sendBatch(owner, txs);
    } else {
      for (const [i, tx] of txs.entries()) {
        setBusy(txs.length > 1 ? `${i + 1}/${txs.length} · Approve in your wallet…` : "Approve in your wallet…");
        await sendInjected(tx);
      }
    }
    await add(info.name);
  });

  const review = step.kind === "review" ? step : null, info = review?.info;
  const mine = !!info && (info.imported || info.operator || (info.owned && !review?.wallet));

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add an ENS name</DialogTitle>
          <DialogDescription>Bring a name you own on ENSv2 (Sepolia). Agentflare creates agents under it with your JAW account as operator.</DialogDescription>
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
            {mine ? (
              <Alert><AlertDescription>{info.imported ? "This name is already in your account." : `Your JAW account ${info.owned ? "owns" : "operates"} this name.`}</AlertDescription></Alert>
            ) : review?.wallet && info.owned ? (
              <Alert><AlertDescription>
                {!info.can_delegate
                  ? `${short(review.wallet)} owns ${info.name} but cannot grant roles on it: it lacks admin roles on the name's registry.`
                  : info.subregistry
                    ? `${short(review.wallet)} owns ${info.name}. It will grant your JAW account ${short(address)} the roles to create and manage agents under the name. Ownership stays with ${short(review.wallet)}.`
                    : `${info.name} has no subname registry yet. ${short(review.wallet)} will deploy one with your JAW account ${short(address)} allowed to create agents, then point the name at it: one transaction if your wallet batches calls, otherwise three. Ownership stays with ${short(review.wallet)}.`}
              </AlertDescription></Alert>
            ) : (
              <Alert><AlertDescription>{info.name} is owned by {short(info.owner)}. Connect that wallet to delegate it to your JAW account.</AlertDescription></Alert>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep({ kind: "name" })}>Back</Button>
              {mine ? (
                <Button disabled={!!busy || info.imported} onClick={() => run("Adding…", () => add(info.name))}>{busy ?? "Add name"}</Button>
              ) : review?.wallet && info.owned ? (
                <Button disabled={!!busy || !info.can_delegate} onClick={() => delegate(info, review.wallet!)}>{busy ?? (info.subregistry ? "Grant roles and add" : "Set up and add")}</Button>
              ) : busy || wallets.length < 2 ? (
                <Button disabled={!!busy} onClick={() => connect(info, wallets[0])}>{busy ?? "Connect owner wallet"}</Button>
              ) : (
                wallets.map((w) => (
                  <Button key={w.id} onClick={() => connect(info, w)}>
                    {w.icon && <Image src={w.icon} alt="" width={16} height={16} unoptimized className="rounded-sm" />}{w.name}
                  </Button>
                ))
              )}
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
