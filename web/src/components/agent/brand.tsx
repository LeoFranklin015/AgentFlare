import Image from "next/image";

const APP_BRANDS: [RegExp, string][] = [
  [/chatgpt|openai/i, "openai"],
  [/claude|anthropic/i, "claude"],
  [/grok|xai/i, "grok"],
  [/gemini|google/i, "googlegemini"],
];

/** The brand logo for an app's OAuth client name, or the MCP logo for unknown clients. */
export function AppLogo({ app, size = 16 }: { app: string; size?: number }) {
  const src = APP_BRANDS.find(([re]) => re.test(app))?.[1] ?? "modelcontextprotocol";
  return <Image src={`/brands/${src}.svg`} alt="" aria-hidden width={size} height={size} />;
}

export function Brand({ src, size = 16 }: { src: string; size?: number }) {
  return <Image src={`/brands/${src}.svg`} alt="" aria-hidden width={size} height={size} />;
}
