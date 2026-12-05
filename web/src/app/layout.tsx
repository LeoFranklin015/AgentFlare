import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";


export const metadata: Metadata = { title: "Agentflare", description: "The network layer for your agent: ENS identity, inbox, wallet and MCP." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased"><Providers>{children}</Providers></body>
    </html>
  );
}
