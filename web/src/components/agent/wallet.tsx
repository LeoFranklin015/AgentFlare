"use client";
import { Ban, CalendarClock, Coins, Receipt, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Empty, KeyValues } from "@/components/shared/bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { errorText, short, toWei } from "@/lib/format";
import { BASESCAN, baseSepoliaBalance, connect, BASE_SEPOLIA, grantAllowance, revokeAllowance, sendGas } from "@/lib/jaw";
import { useOwnerTx } from "@/lib/owner-tx";
import type { Agent, Hex } from "@/lib/types";

type Props = { agent: Agent; onChange: () => void };
const MAX_PERMISSION_DAYS = 30;

/** Runs a JAW step with toasts; returns false when it failed. */
async function step(label: string, f: (id: string | number) => Promise<void>) {
  const id = toast.loading(label);
  try { await f(id); return true; } catch (e) { toast.error(errorText(e), { id }); return false; }
}

function Connect({ agent: a, onChange }: Props) {
  const [amount, setAmount] = useState("0.01"), [gas, setGas] = useState("0.002"), [busy, setBusy] = useState(false);
  const grant = async () => {
    setBusy(true);
    await step("Sign in with your passkey…", async (id) => {
      const account = await connect(BASE_SEPOLIA);
      const need = toWei(gas || "0") + toWei("0.001"), balance = await baseSepoliaBalance(account);
      if (balance < need) throw new Error(`Your passkey account ${short(account)} needs Base Sepolia ETH for the gas top-up and fees. Send some to it and try again.`);
      const expiry = Math.floor(Math.min(a.lease?.expiry ?? Infinity, Date.now() / 1000 + MAX_PERMISSION_DAYS * 86400));
      toast.loading("Approve the allowance with your passkey…", { id });
      const res = await grantAllowance(a.agent_key, a.name, amount, expiry);
      if (toWei(gas || "0") > 0n) { toast.loading("Approve the gas top-up with your passkey…", { id }); await sendGas(res.account, a.agent_key, gas); }
      await api(`/api/agents/${a.name}/wallet`, { body: { account: res.account, permission_id: res.permissionId } });
      toast.success(`Wallet connected: ${amount} ETH a day`, { id });
      onChange();
    });
    setBusy(false);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Connect a wallet</CardTitle>
        <CardDescription>Your passkey account grants the agent key a daily ETH allowance on Base Sepolia. The cap and expiry are enforced on-chain by the on-chain Permissions Manager; the agent pays with <code>wallet_send</code> and never holds your funds.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="overflow-hidden rounded-lg border">
          {([
            [Coins, "Daily cap in native ETH", "Enforced on-chain by the on-chain Permissions Manager"],
            [CalendarClock, "Ends with the lease", `At most ${MAX_PERMISSION_DAYS} days, then the agent must be granted again`],
            [Ban, "Revoke any time", "The kill switch also stops every payment at the edge"],
          ] as const).map(([Icon, t, d]) => (
            <div key={t} className="flex items-center gap-3 border-b border-border-soft px-4 py-2.5 last:border-b-0">
              <Icon className="size-4 text-muted-foreground" /><span className="text-sm font-medium">{t}</span><span className="flex-1 text-right text-[13px] text-muted-foreground">{d}</span>
            </div>
          ))}
        </div>
        <form className="flex flex-wrap items-end gap-4" onSubmit={(e) => { e.preventDefault(); grant(); }}>
          <div className="grid gap-2"><Label htmlFor="allowance">Daily allowance (ETH)</Label><Input id="allowance" className="w-40" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="grid gap-2"><Label htmlFor="gas">Gas top-up for the agent key (ETH)</Label><Input id="gas" className="w-40" value={gas} onChange={(e) => setGas(e.target.value)} /></div>
          <Button type="submit" disabled={busy || !(Number(amount) > 0)}>Grant allowance</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Connected({ agent: a, onChange }: Props) {
  const w = a.wallet!, { action } = useOwnerTx();
  const [gas, setGas] = useState("0.002"), [busy, setBusy] = useState(false);
  const busyRun = async (f: () => Promise<unknown>) => { setBusy(true); await f(); setBusy(false); };
  const published = a.records["agentflare-wallet"]?.toLowerCase() === w.account?.toLowerCase();
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div><CardTitle className="text-base">Passkey wallet</CardTitle><CardDescription className="mt-1">The agent spends from your account under this permission. Revoke it any time.</CardDescription></div>
          <div className="flex gap-2">
            {published ? null : <Button variant="outline" disabled={busy} onClick={() => busyRun(async () => (await action(a.name, "publish_wallet", {}, "Wallet published in ENS")) && onChange())}>Publish in ENS</Button>}
            <Button variant="destructive" disabled={busy} onClick={() => busyRun(() => step("Approve the revoke with your passkey…", async (id) => {
              await revokeAllowance(w.account as Hex, w.permission_id as Hex);
              await api(`/api/agents/${a.name}/wallet`, { method: "DELETE" });
              toast.success("Allowance revoked", { id });
              onChange();
            }))}>Revoke allowance</Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-4 overflow-hidden rounded-lg border">
            <div className="flex justify-between border-b bg-muted px-4 py-2 text-xs font-semibold text-muted-foreground"><span>Policy</span><span>Limit</span></div>
            {([
              ["Spend native ETH", `${w.allowance_eth} ETH per ${w.period}`],
              ["Remaining this period", `${w.remaining_eth} ETH`],
              ["Valid until", w.permission_expires_at ? new Date(w.permission_expires_at).toLocaleDateString() : "—"],
            ] as const).map(([k, v]) => (
              <div key={k} className="flex items-center gap-3 border-b border-border-soft px-4 py-2.5 text-sm last:border-b-0">
                <ShieldCheck className="size-4 text-muted-foreground" /><span className="flex-1 font-medium">{k}</span><span className="text-muted-foreground tabular-nums">{v}</span>
              </div>
            ))}
          </div>
          <KeyValues rows={[
            ["Account", w.account, w.account], ["Chain", w.chain], ["Allowance", `${w.allowance_eth} ETH per ${w.period}`],
            ["Spent this period", `${w.spent_this_period_eth} ETH`], ["Remaining", `${w.remaining_eth} ETH`], ["Account balance", `${w.account_balance_eth} ETH`],
            ["Agent key gas", `${w.gas_balance_eth} ETH`], ["Expires", w.permission_expires_at ? new Date(w.permission_expires_at).toLocaleString() : "—"],
            ["Permission", w.permission_id, w.permission_id],
          ]} />
          <form className="mt-4 flex items-end gap-2 border-t pt-4" onSubmit={(e) => { e.preventDefault(); busyRun(() => step("Approve the top-up with your passkey…", async (id) => { await sendGas(w.account as Hex, a.agent_key, gas); toast.success("Gas sent", { id }); onChange(); })); }}>
            <div className="grid gap-2"><Label htmlFor="topup">Top up agent key gas (ETH)</Label><Input id="topup" className="w-40" value={gas} onChange={(e) => setGas(e.target.value)} /></div>
            <Button type="submit" variant="outline" disabled={busy || !(Number(gas) > 0)}>Top up</Button>
          </form>
        </CardContent>
      </Card>
      <Card className="py-0">
        <div className="border-b p-4 font-medium">Payments</div>
        {w.payments?.length ? (
          <Table>
            <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>To</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Memo</TableHead><TableHead>Status</TableHead><TableHead>Transaction</TableHead></TableRow></TableHeader>
            <TableBody>
              {w.payments.map((p, i) => (
                <TableRow key={p.tx_hash ?? i}>
                  <TableCell>{new Date(p.ts).toLocaleString()}</TableCell>
                  <TableCell className="font-mono text-xs">{p.to_input && p.to_input !== p.to_addr ? `${p.to_input} (${short(p.to_addr)})` : short(p.to_addr)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.amount_eth} ETH</TableCell>
                  <TableCell className="max-w-48 truncate">{p.memo ?? ""}</TableCell>
                  <TableCell>{p.status}</TableCell>
                  <TableCell>{p.tx_hash ? <a className="font-mono text-xs underline" target="_blank" rel="noreferrer" href={`${BASESCAN}/tx/${p.tx_hash}`}>{short(p.tx_hash)}</a> : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty icon={Receipt}>No payments yet.</Empty>}
      </Card>
    </div>
  );
}

export function AgentWallet(p: Props) {
  return p.agent.wallet?.configured ? <Connected {...p} /> : <Connect {...p} />;
}
