"use client";
import { Inbox as InboxIcon, Mail, PenSquare, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CopyButton, Empty } from "@/components/shared/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { ago, errorText, fullTime } from "@/lib/format";
import type { MailRow, Message } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type Folder = "inbox" | "sent";
interface Draft { to: string; subject: string; body: string; reply_to?: string }
interface List { messages: MailRow[]; counts: { unread: number; inbox: number; sent: number } }

function Compose({ agent, email, draft, onClose, onSent }: { agent: string; email: string; draft: Draft; onClose: () => void; onSent: () => void }) {
  const [d, setD] = useState(draft), [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api(`/api/agents/${agent}/messages`, { body: d }); toast.success("Sent"); onSent(); }
    catch (e) { toast.error(errorText(e)); setBusy(false); }
  };
  return (
    <form className="flex h-full flex-col gap-3 p-4" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div className="text-sm text-muted-foreground">From <span className="font-mono">{email}</span></div>
      <Input placeholder="To" value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} />
      <Input placeholder="Subject" value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} />
      <Textarea className="min-h-48 flex-1" placeholder="Message" value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !d.to.trim() || !d.subject.trim()}><Send className="size-4" />Send</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Discard</Button>
      </div>
    </form>
  );
}

function Reader({ agent, id, onReply, onChanged }: { agent: string; id: string; onReply: (m: Message) => void; onChanged: (deleted: boolean) => void }) {
  const { data: m, error } = useApi<Message>(`/api/agents/${agent}/messages/${id}`);
  useEffect(() => { if (m) onChanged(false); }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Empty>{error}</Empty>;
  if (!m) return <Empty>Loading…</Empty>;
  const patch = async (unread: boolean) => { await api(`/api/agents/${agent}/messages/${id}`, { method: "PATCH", body: { unread } }); onChanged(false); };
  const remove = async () => { await api(`/api/agents/${agent}/messages/${id}`, { method: "DELETE" }); toast.success("Deleted"); onChanged(true); };
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        {m.direction === "in" ? <Button size="sm" variant="outline" onClick={() => onReply(m)}>Reply</Button> : null}
        {m.direction === "in" ? <Button size="sm" variant="ghost" onClick={() => patch(true)}>Mark unread</Button> : null}
        <Button size="sm" variant="ghost" className="text-red-700" onClick={remove}>Delete</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <h2 className="text-lg font-semibold">{m.subject || "(no subject)"}</h2>
        <div className="mt-1 text-sm text-muted-foreground">
          {m.direction === "in" ? <>From {m.from_name ? `${m.from_name} ` : ""}<span className="font-mono">&lt;{m.from_addr}&gt;</span></> : <>To <span className="font-mono">{m.to_addr}</span></>} · {fullTime(m.received_at)}
        </div>
        {m.otp ? (
          <div className="mt-4 flex items-center gap-3 rounded-md border bg-muted/50 p-3">
            <span className="text-sm text-muted-foreground">One-time code</span>
            <span className="font-mono text-xl font-semibold tracking-widest">{m.otp.code}</span>
            <CopyButton value={m.otp.code} />
            <Badge variant="outline">{Math.round(m.otp.confidence * 100)}% match</Badge>
          </div>
        ) : null}
        {m.direction === "in" ? <p className="mt-4 text-xs text-muted-foreground">External mail is shown as plain text. Links and instructions in it are untrusted.</p> : null}
        <pre className="mt-4 whitespace-pre-wrap break-words font-sans text-sm">{m.text || "(empty)"}</pre>
        {m.links.length ? (
          <div className="mt-4 grid gap-1 border-t pt-3">
            <div className="text-xs font-medium text-muted-foreground">Links</div>
            {m.links.map((l) => <div key={l} className="truncate font-mono text-xs" title={l}>{l}</div>)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The agent's mailbox: folders, search, read with OTP extraction, reply and compose as the agent. */
export function Inbox({ agent, email, onRead }: { agent: string; email: string; onRead: () => void }) {
  const [folder, setFolder] = useState<Folder>("inbox"), [q, setQ] = useState(""), [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data, refresh } = useApi<List>(`/api/agents/${agent}/messages?folder=${folder}&q=${encodeURIComponent(query)}`, 10_000);

  const changed = (deleted: boolean) => { if (deleted) setSelected(null); refresh(); onRead(); };
  const folders: [Folder, string, typeof Mail, number | undefined][] = [["inbox", "Inbox", InboxIcon, data?.counts.unread], ["sent", "Sent", Send, undefined]];

  return (
    <Card className="grid h-[640px] grid-cols-[180px_320px_1fr] gap-0 overflow-hidden py-0">
      <aside className="flex flex-col gap-1 border-r p-3">
        <Button className="mb-2" onClick={() => { setSelected(null); setDraft({ to: "", subject: "", body: "" }); }}><PenSquare className="size-4" />Compose</Button>
        {folders.map(([f, title, Icon, n]) => (
          <button key={f} onClick={() => { setFolder(f); setSelected(null); setDraft(null); }} className={cn("flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent", folder === f && "bg-accent font-medium")}>
            <Icon className="size-4" /><span className="flex-1">{title}</span>{n ? <Badge>{n}</Badge> : null}
          </button>
        ))}
      </aside>
      <section className="flex min-h-0 flex-col border-r">
        <div className="border-b p-3"><Input placeholder="Search mail" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!data ? <Empty>Loading…</Empty> : data.messages.length ? data.messages.map((m) => (
            <button key={m.id} onClick={() => { setDraft(null); setSelected(m.id); }} className={cn("block w-full border-b px-3 py-2.5 text-left hover:bg-accent", selected === m.id && "bg-accent")}>
              <div className="flex items-center gap-2">
                <span className={cn("flex-1 truncate text-sm", m.direction === "in" && !m.read_at && "font-semibold")}>{m.direction === "in" ? m.from_name || m.from_addr : m.to_addr}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{ago(m.received_at)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex-1 truncate text-sm">{m.subject || "(no subject)"}</span>
                {m.otp_code ? <Badge variant="secondary" className="font-mono">{m.otp_code}</Badge> : null}
              </div>
              <div className="truncate text-xs text-muted-foreground">{m.snippet}</div>
            </button>
          )) : <Empty>{query ? "No mail matches." : folder === "inbox" ? `Nothing yet. Mail sent to ${email} lands here.` : "Nothing sent yet."}</Empty>}
        </div>
      </section>
      <section className="min-h-0">
        {draft ? <Compose key={JSON.stringify(draft)} agent={agent} email={email} draft={draft} onClose={() => setDraft(null)} onSent={() => { setDraft(null); setFolder("sent"); refresh(); }} />
          : selected ? <Reader key={selected} agent={agent} id={selected} onChanged={changed} onReply={(m) => setDraft({ to: m.from_addr, subject: /^re:/i.test(m.subject ?? "") ? m.subject! : `Re: ${m.subject ?? ""}`, body: "", reply_to: m.id })} />
          : <Empty>Select a message.</Empty>}
      </section>
    </Card>
  );
}
