export const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const label = (name: string) => name.split(".")[0];
export const parentOf = (name: string) => name.split(".").slice(1).join(".");

export function ago(t: number) {
  const s = Math.floor(Date.now() / 1000 - t);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t * 1000).toLocaleDateString();
}
export const fullTime = (t: number) => new Date(t * 1000).toLocaleString();
export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
/** A readable message for thrown values, including the plain `{ code, message }` objects wallets reject with. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object") {
    const o = e as { message?: unknown; error?: unknown };
    if (typeof o.message === "string" && o.message) return o.message;
    if (o.error) return errorText(o.error);
    try { return JSON.stringify(e); } catch { /* fall through */ }
  }
  return String(e);
}

/** Decimal ETH string to wei. */
export function toWei(x: string) {
  const [i, f = ""] = x.trim().split(".");
  return BigInt(i || "0") * 10n ** 18n + BigInt((f + "0".repeat(18)).slice(0, 18));
}
export const isLabel = (l: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(l);
export const isAddress = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);
