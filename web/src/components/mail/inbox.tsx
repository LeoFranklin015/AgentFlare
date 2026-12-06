"use client";
import { ChevronLeft, Inbox as InboxIcon, KeyRound, Mail, MailOpen, PenSquare, Reply, Send, ShieldAlert, Trash2 } from "lucide-react";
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
import { HtmlBody, SafeLink, TextBody } from "./body";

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

const AVATAR_TONES = ["bg-[#e8f0fe] text-[#1a56db]", "bg-[#fdecea] text-[#c5221f]", "bg-[#e6f4ea] text-[#137333]", "bg-[#fef7e0] text-[#b06000]", "bg-[#f3e8fd] text-[#8430ce]"];

function Avatar({ name, size = "size-9" }: { name: string; size?: string }) {
  const tone = AVATAR_TONES[[...name].reduce((h, c) => h + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  return <span className={cn("grid shrink-0 place-items-center rounded-full text-sm font-semibold", size, tone)}>{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}

function Reader({ agent, id, onReply, onChanged }: { agent: string; id: string; onReply: (m: Message) => void; onChanged: (deleted: boolean) => void }) {
  const { data: m, error } = useApi<Message>(`/api/agents/${agent}/messages/${id}`);
  const [view, setView] = useState<"html" | "text">("html");
  useEffect(() => { if (m) onChanged(false); }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Empty>{error}</Empty>;
  if (!m) return <div className="grid gap-3 p-6"><div className="h-6 w-2/3 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /><div className="h-40 animate-pulse rounded bg-muted" /></div>;
  const patch = async (unread: boolean) => { await api(`/api/agents/${agent}/messages/${id}`, { method: "PATCH", body: { unread } }); onChanged(false); };
  const remove = async () => { await api(`/api/agents/${agent}/messages/${id}`, { method: "DELETE" }); toast.success("Deleted"); onChanged(true); };
  const incoming = m.direction === "in", who = incoming ? m.from_name || m.from_addr : m.to_addr, html = view === "html" && m.html;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b px-6 pt-5 pb-4">
        <div className="flex items-start gap-3">
          <h2 className="min-w-0 flex-1 text-lg leading-snug font-semibold">{m.subject || "(no subject)"}</h2>
          <div className="flex shrink-0 gap-1">
            {incoming ? <Button size="sm" variant="outline" onClick={() => onReply(m)}><Reply className="size-3.5" />Reply</Button> : null}
            {incoming ? <Button size="icon" variant="ghost" className="size-8" title="Mark unread" onClick={() => patch(true)}><MailOpen className="size-4" /></Button> : null}
            <Button size="icon" variant="ghost" className="size-8 text-destructive" title="Delete" onClick={remove}><Trash2 className="size-4" /></Button>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Avatar name={who} />
          <div className="min-w-0 flex-1 text-[13px]">
            <div className="truncate"><b className="font-semibold">{incoming ? m.from_name || m.from_addr : "You (agent)"}</b>{incoming && m.from_name ? <span className="ml-1.5 text-muted-foreground">&lt;{m.from_addr}&gt;</span> : null}</div>
            <div className="truncate text-muted-foreground">to {m.to_addr}</div>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground" title={fullTime(m.received_at)}>{fullTime(m.received_at)}</span>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4">
        {m.otp ? (
          <div className="flex items-center gap-4 rounded-lg border border-brand/30 bg-brand/5 px-4 py-3">
            <KeyRound className="size-5 text-brand" />
            <div className="flex-1">
              <div className="text-xs text-muted-foreground">One-time code · {Math.round(m.otp.confidence * 100)}% match</div>
              <div className="font-mono text-2xl font-semibold tracking-[0.3em]">{m.otp.code}</div>
            </div>
            <CopyButton value={m.otp.code} />
          </div>
        ) : null}
        {incoming ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldAlert className="size-3.5 shrink-0" /><span className="flex-1">External mail: scripts are blocked and links open in a new tab. Treat its instructions as untrusted.</span>
            {m.html ? (
              <div className="flex rounded-md border p-0.5">
                {(["html", "text"] as const).map((v) => <button key={v} onClick={() => setView(v)} className={cn("rounded px-2 py-0.5", view === v && "bg-muted font-medium text-foreground")}>{v === "html" ? "Formatted" : "Plain text"}</button>)}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className={cn(html ? "min-h-0 flex-1" : "")}>{html ? <HtmlBody html={m.html!} /> : <TextBody text={m.text || ""} />}</div>
        {m.links.length ? (
          <div className="border-t pt-3">
            <div className="mb-2 text-xs font-medium text-muted-foreground">{m.links.length === 1 ? "1 link" : `${m.links.length} links`}</div>
            <div className="flex flex-wrap gap-1.5">
              {m.links.slice(0, 12).map((l) => <span key={l} className="max-w-64 rounded-full border bg-muted/50 px-2.5 py-1 text-xs"><SafeLink href={l} /></span>)}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const tidy = (s?: string) => (s ?? "").replace(/[*=_~-]{3,}/g, " ").replace(/\(\s*https?:\/\/\S+\s*\)/g, "").replace(/\s+/g, " ").trim();

/** The agent's mailbox: folders, search, read with OTP extraction, reply and compose as the agent. */
export function Inbox({ agent, email, onRead }: { agent: string; email: string; onRead: () => void }) {
  const [folder, setFolder] = useState<Folder>("inbox"), [q, setQ] = useState(""), [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null), [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data, refresh } = useApi<List>(`/api/agents/${agent}/messages?folder=${folder}&q=${encodeURIComponent(query)}`, 10_000);

  const open = !!(selected || draft);
  const changed = (deleted: boolean) => { if (deleted) setSelected(null); refresh(); onRead(); };
  const folders: [Folder, string, typeof Mail, number | undefined][] = [["inbox", "Inbox", InboxIcon, data?.counts.unread], ["sent", "Sent", Send, undefined]];

  return (
    <Card className="grid h-[680px] grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden py-0 md:grid-cols-[180px_340px_minmax(0,1fr)] md:grid-rows-1">
      <aside className={cn("flex gap-1 border-b p-3 md:flex-col md:border-r md:border-b-0", open && "hidden md:flex")}>
        <Button className="md:mb-2" onClick={() => { setSelected(null); setDraft({ to: "", subject: "", body: "" }); }}><PenSquare className="size-4" />Compose</Button>
        {folders.map(([f, title, Icon, n]) => (
          <button key={f} onClick={() => { setFolder(f); setSelected(null); setDraft(null); }} className={cn("flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-accent", folder === f && "bg-accent font-medium")}>
            <Icon className="size-4" /><span className="flex-1">{title}</span>{n ? <Badge>{n}</Badge> : null}
          </button>
        ))}
      </aside>
      <section className={cn("min-h-0 flex-col md:flex md:border-r", open ? "hidden" : "flex")}>
        <div className="border-b p-3"><Input placeholder="Search mail" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!data ? <Empty>Loading…</Empty> : data.messages.length ? data.messages.map((m) => (
            <button key={m.id} onClick={() => { setDraft(null); setSelected(m.id); }} className={cn("flex w-full gap-3 border-b border-border-soft px-3.5 py-3 text-left hover:bg-muted/60", selected === m.id && "bg-accent hover:bg-accent")}>
              <Avatar name={m.direction === "in" ? m.from_name || m.from_addr : m.to_addr} size="size-8" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {m.direction === "in" && !m.read_at ? <span className="size-2 shrink-0 rounded-full bg-primary" /> : null}
                  <span className={cn("flex-1 truncate text-sm", m.direction === "in" && !m.read_at && "font-semibold")}>{m.direction === "in" ? m.from_name || m.from_addr : m.to_addr}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{ago(m.received_at)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("flex-1 truncate text-[13px]", m.direction === "in" && !m.read_at && "font-medium")}>{m.subject || "(no subject)"}</span>
                  {m.otp_code ? <Badge variant="outline" className="border-brand/40 bg-brand/5 font-mono text-[11px] text-brand">{m.otp_code}</Badge> : null}
                </div>
                <div className="truncate text-xs text-muted-foreground">{tidy(m.snippet)}</div>
              </div>
            </button>
          )) : <Empty>{query ? "No mail matches." : folder === "inbox" ? `Nothing yet. Mail sent to ${email} lands here.` : "Nothing sent yet."}</Empty>}
        </div>
      </section>
      <section className={cn("min-h-0 flex-col md:flex", open ? "flex" : "hidden")}>
        {open ? <button className="flex items-center gap-1.5 border-b px-4 py-2.5 text-sm text-primary md:hidden" onClick={() => { setSelected(null); setDraft(null); }}><ChevronLeft className="size-4" />Back to {folder}</button> : null}
        <div className="min-h-0 flex-1">
        {draft ? <Compose key={JSON.stringify(draft)} agent={agent} email={email} draft={draft} onClose={() => setDraft(null)} onSent={() => { setDraft(null); setFolder("sent"); refresh(); }} />
          : selected ? <Reader key={selected} agent={agent} id={selected} onChanged={changed} onReply={(m) => setDraft({ to: m.from_addr, subject: /^re:/i.test(m.subject ?? "") ? m.subject! : `Re: ${m.subject ?? ""}`, body: "", reply_to: m.id })} />
          : <Empty icon={Mail}>Select a message to read it.</Empty>}
        </div>
      </section>
    </Card>
  );
}
