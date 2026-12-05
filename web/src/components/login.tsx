"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";
import { Logo } from "./logo";

export function Login() {
  const { signIn, signingIn } = useAuth();
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-6">
      <Card className="w-full max-w-sm">
        <CardContent className="flex flex-col items-center gap-4 px-8 py-6 text-center">
          <Logo size={44} />
          <h1 className="text-xl font-semibold">Log in to Agentflare</h1>
          <p className="text-sm text-muted-foreground">Your passkey is your account: a JAW smart account that signs for your agents and holds their wallet. No extension, no seed phrase.</p>
          <Button className="w-full" onClick={signIn} disabled={signingIn}>{signingIn ? "Waiting for JAW…" : "Continue with passkey"}</Button>
          <p className="text-xs text-muted-foreground">Sepolia testnet · ENSv2</p>
        </CardContent>
      </Card>
    </main>
  );
}
