"use client";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "./api";
import { errorText } from "./format";
import { useAuth } from "./auth";
import { sendViaSession } from "./jaw";
import type { Hex, Tx } from "./types";

type Send = (txs: Tx[], done?: string) => Promise<Hex | null>;
interface OwnerTx { send: Send; action: (agent: string, action: string, extra?: Record<string, unknown>, done?: string) => Promise<Hex | null> }

const OwnerTxContext = createContext<OwnerTx | null>(null);

/**
 * Runs owner transactions on Sepolia from the owner's JAW account. The first one asks for a session approval,
 * explained in a dialog before JAW opens.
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

  const action = useCallback<OwnerTx["action"]>(async (agent, act, extra = {}, done) => {
    try {
      const { tx } = await api<{ tx: Tx }>(`/api/agents/${agent}/tx`, { body: { action: act, ...extra } });
      return await send([tx], done);
    } catch (e) { toast.error(errorText(e)); return null; }
  }, [send]);

  return (
    <OwnerTxContext.Provider value={{ send, action }}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enable agent sessions</DialogTitle>
            <DialogDescription>
              Approve once in JAW and this browser can create and manage your agents for 30 days without another prompt.
              The approval only covers Agentflare&apos;s ENS calls for your names, and Agentflare pays the gas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => close(false)}>Cancel</Button>
            <Button onClick={() => close(true)}>Continue in JAW</Button>
          </DialogFooter>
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
