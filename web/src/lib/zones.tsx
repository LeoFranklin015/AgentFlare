"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useApi } from "./use-api";
import type { ZoneSummary } from "./types";

interface Zones { zones: ZoneSummary[] | null; refresh: () => Promise<void> }
const ZonesContext = createContext<Zones | null>(null);

/** The signed-in owner's names (imported zones and parents of their agents), shared by the sidebar and pages. */
export function ZonesProvider({ children }: { children: ReactNode }) {
  const { data, refresh } = useApi<{ zones: ZoneSummary[] }>("/api/zones");
  return <ZonesContext.Provider value={{ zones: data?.zones ?? null, refresh }}>{children}</ZonesContext.Provider>;
}

export function useZones() {
  const z = useContext(ZonesContext);
  if (!z) throw new Error("useZones outside ZonesProvider");
  return z;
}
