import { useEffect, useState, useSyncExternalStore } from "react";

/** The example agent shown across the landing page. */
export const DEMO_AGENT = "shopper.agentflare.eth";
export const DEMO_EMAIL = "shopper.agentflare@agents.leofranklin.me";
export const DEMO_WALLET = "0x9882…6Aa4";

/** Advances a counter every `ms` milliseconds; drives the page's looping animations. Pass `paused` to stop it. */
export function useTick(ms: number, paused = false) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms, paused]);
  return tick;
}

const REDUCED = "(prefers-reduced-motion: reduce)";

/** True when the visitor asked the OS for less motion. */
export function usePrefersReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const m = matchMedia(REDUCED);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => matchMedia(REDUCED).matches,
    () => false,
  );
}
