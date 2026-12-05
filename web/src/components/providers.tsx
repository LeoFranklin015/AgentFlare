"use client";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth";
import { OwnerTxProvider } from "@/lib/owner-tx";
import { ZonesProvider } from "@/lib/zones";
import { AppShell } from "./app-shell";
import { Login } from "./login";

/** Remounts the session-scoped providers when the signed-in owner changes. */
function Session({ children }: { children: ReactNode }) {
  const { address, ready } = useAuth();
  if (usePathname().startsWith("/connect")) return children;
  if (!ready) return null;
  if (!address) return <Login />;
  return (
    <ZonesProvider key={address}>
      <OwnerTxProvider><AppShell>{children}</AppShell></OwnerTxProvider>
    </ZonesProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <TooltipProvider>
        <Suspense><Session>{children}</Session></Suspense>
        <Toaster position="bottom-right" richColors />
      </TooltipProvider>
    </AuthProvider>
  );
}
