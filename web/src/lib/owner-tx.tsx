"use client";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "./api";
import { errorText } from "./format";
import { useAuth } from "./auth";
import { sendViaSession, sendWithPasskey } from "./jaw";
import type { Hex, Tx } from "./types";

type Send = (txs: Tx[], done?: string) => Promise<Hex | null>;
interface OwnerTx { send: Send; approve: Send; action: (agent: string, action: string, extra?: Record<string, unknown>, done?: string) => Promise<Hex | null> }

const OwnerTxContext = createContext<OwnerTx | null>(null);

/**
 * Runs owner transactions on Sepolia from the owner's JAW account. `approve` asks for the passkey every time and sends
 * one batch; `send` uses the browser's session key, whose one-time approval is explained in a dialog before JAW opens.
 */
export function OwnerTxProvider({ children }: { children: ReactNode }) {
  const { address } = useAuth();
  const [open, setOpen] = useState(false);
  const answer = useRef<{ ok: () => void; cancel: (e: Error) => void } | null>(null);

  const confirm = () => new Promise<void>((ok, cancel) => { answer.current = { ok, cancel }; setOpen(true); });
  const close = (ok: boolean) => {
    setOpen(false);
    if (ok) answer.current?.ok(); else answer.current?.cancel(new Error("Cancelled"));
    answer.current = null;
  };

  const send = useCallback<Send>(async (txs, done) => {
    if (!address) return null;
    const id = toast.loading("Preparing…");
    try {
      const hash = await sendViaSession(address, txs, confirm, (m) => toast.loading(m, { id }));
      toast.success(done ?? "Done", { id });
      return hash;
    } catch (e) {
      toast.error(errorText(e), { id });
      return null;
    }
  }, [address]);

  const approve = useCallback<Send>(async (txs, done) => {
    if (!address) return null;
    const id = toast.loading("Preparing…");
    try {
      const hash = await sendWithPasskey(address, txs, (m) => toast.loading(m, { id }));
      toast.success(done ?? "Done", { id });
      return hash;
    } catch (e) {
      toast.error(errorText(e), { id });
      return null;
    }
  }, [address]);

  const action = useCallback<OwnerTx["action"]>(async (agent, act, extra = {}, done) => {
    try {
      const { tx } = await api<{ tx: Tx }>(`/api/agents/${agent}/tx`, { body: { action: act, ...extra } });
      return await send([tx], done);
    } catch (e) { toast.error(errorText(e)); return null; }
  }, [send]);

  return (
    <OwnerTxContext.Provider value={{ send, approve, action }}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
        <DialogContent className="max-w-[440px] gap-0 rounded-[14px] px-8 pt-9 pb-7 text-center sm:max-w-[440px]">
          <div className="flex justify-center"><Logo size={56} /></div>
          <DialogHeader className="items-center">
            <DialogTitle className="mt-4 mb-2.5 text-2xl font-semibold">Enable agent sessions</DialogTitle>
            <DialogDescription className="text-[15px] leading-normal text-muted-foreground">
              Approve once with your passkey to create, switch and renew your agents without wallet prompts. Agentflare covers the gas.
            </DialogDescription>
          </DialogHeader>
          <ul className="mx-auto mt-3.5 mb-5.5 max-w-80 list-disc pl-5 text-left text-[13px] leading-[1.7] text-muted-foreground">
            <li>Only Agentflare&apos;s ENS actions on names you own</li>
            <li>Can&apos;t move your funds or tokens</li>
            <li>Lasts 30 days; logging out deletes it from this browser</li>
          </ul>
          <Button size="lg" className="h-12 w-full text-[15px]" autoFocus onClick={() => close(true)}>Enable sessions</Button>
        </DialogContent>
      </Dialog>
    </OwnerTxContext.Provider>
  );
}

export function useOwnerTx() {
  const o = useContext(OwnerTxContext);
  if (!o) throw new Error("useOwnerTx outside OwnerTxProvider");
  return o;
}
