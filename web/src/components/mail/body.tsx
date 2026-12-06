"use client";
import { ExternalLink } from "lucide-react";
import { Fragment, type ReactNode } from "react";

const URL_RE = /(https?:\/\/[^\s<>()"']+)/g;
const RULE_RE = /^[\s*=_~-]{4,}$/;

const hostOf = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return u; } };

function SafeLink({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 text-primary hover:underline" title={href}>
      <span className="truncate">{children ?? hostOf(href)}</span><ExternalLink className="size-3 shrink-0" />
    </a>
  );
}

/** A plain-text line with its URLs turned into short links. */
function Line({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return <>{parts.map((p, i) => (i % 2 ? <SafeLink key={i} href={p} /> : <Fragment key={i}>{p}</Fragment>))}</>;
}

/**
 * Plain-text mail laid out for reading: separator lines become rules, "Label ( url )" pairs become links,
 * URLs are shortened to their host, and blank lines split paragraphs.
 */
export function TextBody({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").replace(/([^\n]+?)\s*\n\(\s*(https?:\/\/[^\s)]+)\s*\)/g, "[[$1|$2]]").split("\n");
  const blocks: ReactNode[] = [];
  let para: string[] = [], ruled = true;
  const flush = () => {
    if (!para.length) return;
    const lines = para;
    blocks.push(
      <p key={blocks.length} className="leading-relaxed">
        {lines.map((l, i) => {
          const m = /^\[\[(.+)\|(.+)\]\]$/.exec(l.trim());
          return <Fragment key={i}>{i ? <br /> : null}{m ? <SafeLink href={m[2]}>{m[1].trim()}</SafeLink> : <Line text={l} />}</Fragment>;
        })}
      </p>,
    );
    para = [];
    ruled = false;
  };
  for (const l of lines) {
    if (!l.trim()) flush();
    else if (RULE_RE.test(l)) { flush(); if (!ruled) blocks.push(<hr key={blocks.length} className="border-border-soft" />); ruled = true; }
    else para.push(l);
  }
  flush();
  return <div className="grid gap-3 text-sm break-words">{blocks.length ? blocks : <p className="text-muted-foreground">(empty)</p>}</div>;
}

/** CSP for the mail frame: no scripts, no requests except images and stylesheets over https. */
const FRAME_CSP = "default-src 'none'; img-src https: data: cid:; style-src 'unsafe-inline' https:; font-src https: data:";

/** HTML mail in a sandboxed frame: scripts never run, the frame has no access to the console, links open in a new tab. */
export function HtmlBody({ html }: { html: string }) {
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><base target="_blank"><style>body{margin:0;padding:20px;font:14px/1.55 system-ui,-apple-system,sans-serif;color:#1f1f1f;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${html}</body></html>`;
  return <iframe title="Message" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} className="h-full min-h-[420px] w-full rounded-md border bg-white" />;
}

export { SafeLink, hostOf };
