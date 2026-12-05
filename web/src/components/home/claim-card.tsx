"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, confirmAgent } from "@/lib/api";
import { errorText, isLabel } from "@/lib/format";
import { href } from "@/lib/routes";
import { useZones } from "@/lib/zones";

const FREE_PARENT = "agentflare.eth";
type Check = { available: boolean; reason?: string } | null;

/** Claims a free `<label>.agentflare.eth` agent, sponsored by Agentflare: no wallet popup. */
export function ClaimCard() {
  const router = useRouter(), { refresh } = useZones();
  const [labelInput, setLabel] = useState("");
  const [check, setCheck] = useState<Check>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const value = labelInput.trim().toLowerCase();

  useEffect(() => {
    setCheck(null);
    if (!value) return;
    if (!isLabel(value)) { setCheck({ available: false, reason: "Use lowercase letters, numbers and single hyphens" }); return; }
    const t = setTimeout(() => api<Check>(`/api/names/check?name=${value}.${FREE_PARENT}`).then(setCheck).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [value]);

  const claim = async () => {
    setBusy("Registering on Sepolia…");
    try {
      const { name } = await api<{ name: string }>("/api/agents/claim", { body: { label: value } });
      setBusy("Waiting for ENS…");
      await confirmAgent(name, 40, 6000, 2500);
      await refresh();
      toast.success(`${name} is live`);
      router.push(href.agent(name));
    } catch (e) { toast.error(errorText(e)); setBusy(null); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Claim a free agent name</CardTitle>
        <CardDescription>Your agent gets an ENS name, an MCP endpoint and an email inbox. Agentflare pays the gas.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-wrap items-start gap-3" onSubmit={(e) => { e.preventDefault(); if (check?.available) claim(); }}>
          <div className="flex min-w-64 flex-1 items-center rounded-md border focus-within:ring-2 focus-within:ring-ring">
            <Input className="border-0 shadow-none focus-visible:ring-0" placeholder="research" value={labelInput} onChange={(e) => setLabel(e.target.value)} disabled={!!busy} />
            <span className="pr-3 font-mono text-sm text-muted-foreground">.{FREE_PARENT}</span>
          </div>
          <Button type="submit" disabled={!check?.available || !!busy}>{busy ?? "Claim"}</Button>
        </form>
        {check ? <p className={`mt-2 text-sm ${check.available ? "text-emerald-700" : "text-red-700"}`}>{check.available ? `${value}.${FREE_PARENT} is available` : check.reason}</p> : null}
      </CardContent>
    </Card>
  );
}
