"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/shared/bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, confirmAgent } from "@/lib/api";
import { errorText, isLabel } from "@/lib/format";
import { useOwnerTx } from "@/lib/owner-tx";
import { href } from "@/lib/routes";
import type { Tx } from "@/lib/types";
import { useZones } from "@/lib/zones";

/** Creates an agent under a name the owner holds: Agentflare builds the ENS transactions, the owner's JAW account sends them. */
export default function CreateAgentPage() {
  const zone = useSearchParams().get("name") ?? "", router = useRouter(), { send } = useOwnerTx(), { refresh } = useZones();
  const [form, setForm] = useState({ label: "", context: "", lease_days: "30" });
  const [busy, setBusy] = useState<string | null>(null);
  const labelValue = form.label.trim().toLowerCase();

  const create = async () => {
    setBusy("Preparing…");
    try {
      const p = await api<{ name: string; txs: Tx[]; followup?: Tx[] }>("/api/agents/prepare", { body: { parent: zone, label: labelValue, context: form.context.trim() || undefined, lease_days: Number(form.lease_days) } });
      setBusy("Sending from your JAW account…");
      if (!(await send(p.txs, p.followup?.length ? "Name registered" : "Transactions confirmed"))) { setBusy(null); return; }
      // The second batch calls the contracts the first one deployed.
      if (p.followup?.length) {
        setBusy("Linking the app registry and switching the agent on…");
        if (!(await send(p.followup, "Agent switched on"))) { setBusy(null); return; }
      }
      setBusy("Waiting for ENS…");
      await confirmAgent(p.name, 20, 4000, 4000);
      await refresh();
      toast.success(`${p.name} is live`);
      router.push(href.agent(p.name));
    } catch (e) { toast.error(errorText(e)); setBusy(null); }
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title="Create agent" description={`A new name under ${zone} with its own MCP endpoint, inbox and agent key.`} />
      <Card>
        <CardContent>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <div className="grid gap-2">
              <Label htmlFor="label">Name</Label>
              <div className="flex items-center rounded-md border focus-within:ring-2 focus-within:ring-ring">
                <Input id="label" className="border-0 shadow-none focus-visible:ring-0" placeholder="research" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
                <span className="pr-3 font-mono text-sm text-muted-foreground">.{zone}</span>
              </div>
              {labelValue && !isLabel(labelValue) ? <p className="text-sm text-red-700">Use lowercase letters, numbers and single hyphens</p> : null}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="context">Description (agent-context record)</Label>
              <Textarea id="context" maxLength={280} placeholder="What this agent does" value={form.context} onChange={(e) => setForm({ ...form, context: e.target.value })} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lease">Lease (days, for registrar-managed names)</Label>
              <Input id="lease" type="number" min={1} className="w-32" value={form.lease_days} onChange={(e) => setForm({ ...form, lease_days: e.target.value })} />
            </div>
            <div><Button type="submit" disabled={!isLabel(labelValue) || !!busy}>{busy ?? "Create agent"}</Button></div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
