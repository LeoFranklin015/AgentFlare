import Image from "next/image";
import { cn } from "@/lib/utils";

const APP_BRANDS: [RegExp, string, string][] = [
  [/chatgpt|openai/i, "openai", "bg-black"],
  [/claude|anthropic/i, "claude", "bg-[#d97757]"],
  [/grok|xai/i, "grok", "bg-black"],
  [/gemini|google/i, "googlegemini", "bg-[#1c69ff]"],
];
const brandOf = (app: string) => APP_BRANDS.find(([re]) => re.test(app)) ?? [null, "modelcontextprotocol", "bg-neutral-800"] as const;

/** The brand logo for an app's OAuth client name, or the MCP logo for unknown clients (white, for dark tiles). */
export function AppLogo({ app, size = 16 }: { app: string; size?: number }) {
  return <Image src={`/brands/${brandOf(app)[1]}.svg`} alt="" aria-hidden width={size} height={size} />;
}

/** The app's logo on its brand-coloured tile. */
export function AppMark({ app, size = 28, className }: { app: string; size?: number; className?: string }) {
  const [, src, tile] = brandOf(app);
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-md", tile, className)} style={{ width: size, height: size }} title={app}>
      <Image src={`/brands/${src}.svg`} alt="" aria-hidden width={Math.round(size * 0.55)} height={Math.round(size * 0.55)} />
    </span>
  );
}

export function Brand({ src, size = 16 }: { src: string; size?: number }) {
  return <Image src={`/brands/${src}.svg`} alt="" aria-hidden width={size} height={size} />;
}
