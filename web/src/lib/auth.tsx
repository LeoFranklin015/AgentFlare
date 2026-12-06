"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api, session } from "./api";
import { errorText } from "./format";
import { configureJaw, signIn as jawSignIn, signOut as jawSignOut } from "./jaw";

interface Auth { address: string | null; ready: boolean; signingIn: boolean; signIn: () => Promise<void>; signOut: () => Promise<void> }

const AuthContext = createContext<Auth | null>(null);

/** Holds the signed-in owner address and loads the JAW config before anything can talk to JAW. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    api<{ jaw_api_key: string; jaw_keys_url: string }>("/api/config")
      .then((c) => {
        configureJaw(c.jaw_api_key, c.jaw_keys_url);
        // A passkey account belongs to one keys app, so a session from another one can't sign here.
        if (session.token() && session.keysUrl() !== c.jaw_keys_url) session.clear();
      })
      .catch((e) => toast.error(`Could not load config: ${errorText(e)}`))
      .finally(() => { setAddress(session.address()); setReady(true); });
    const onExpired = () => setAddress(null);
    window.addEventListener("agentflare:signed-out", onExpired);
    return () => window.removeEventListener("agentflare:signed-out", onExpired);
  }, []);

  const signIn = useCallback(async () => {
    setSigningIn(true);
    try { setAddress(await jawSignIn()); }
    catch (e) { toast.error(errorText(e)); }
    finally { setSigningIn(false); }
  }, []);

  const signOut = useCallback(async () => { await jawSignOut(); setAddress(null); }, []);

  return <AuthContext.Provider value={{ address, ready, signingIn, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const a = useContext(AuthContext);
  if (!a) throw new Error("useAuth outside AuthProvider");
  return a;
}
