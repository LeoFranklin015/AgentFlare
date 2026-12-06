"use client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { Logo } from "./logo";

export function Login() {
  const { signIn, signingIn } = useAuth();
  return (
    <main className="grid min-h-screen place-items-center bg-background p-6">
      <div className="w-full max-w-[420px] rounded-lg border bg-card px-9 pt-9 pb-7 text-center">
        <div className="flex justify-center"><Logo full size={96} /></div>
        <h1 className="mt-4 mb-1.5 text-2xl font-semibold tracking-tight">Log in to Agentflare</h1>
        <p className="text-muted-foreground">Your passkey is your account: a JAW smart account that signs for your agents and holds their wallet. No extension, no seed phrase.</p>
        <Button size="lg" className="mt-5 w-full" onClick={signIn} disabled={signingIn}>{signingIn ? "Waiting for JAW…" : "Continue with passkey"}</Button>
        <p className="mt-4 text-xs text-faint">Sepolia testnet · ENSv2</p>
      </div>
    </main>
  );
}
