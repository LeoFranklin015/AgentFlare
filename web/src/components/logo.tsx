import Image from "next/image";

/** Agentflare mark (the robot cloud), or the full logo with the wordmark when `full` is set. `size` is the height in px. */
export function Logo({ size = 26, full = false }: { size?: number; full?: boolean }) {
  return full
    ? <Image src="/logo.png" alt="Agentflare" width={Math.round(size * 1.625)} height={size} priority />
    : <Image src="/logo-mark.png" alt="" aria-hidden width={Math.round(size * 1.855)} height={size} priority />;
}
