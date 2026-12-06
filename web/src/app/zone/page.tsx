"use client";
import { useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, PageHeader, Status, Verdict } from "@/components/shared/bits";
import * as S from "@/components/zone/sections";
import type { ZoneSection } from "@/lib/routes";
import type { Zone } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const TITLES: Record<ZoneSection, string> = { overview: "Overview", agents: "Agents", email: "Email", apps: "Apps", security: "Security events", analytics: "Analytics", settings: "Settings" };

export default function ZonePage() {
  const q = useSearchParams(), name = q.get("name") ?? "", section = (q.get("s") ?? "overview") as ZoneSection;
  const { data: z, error, refresh } = useApi<Zone>(name ? `/api/zones/${name}` : null, 30_000);
  if (error) return <Empty>{error}</Empty>;
  if (!z) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /></div>;
  const body = {
    overview: <S.Overview z={z} />, agents: <S.Agents z={z} />, email: <S.Email z={z} />, apps: <S.Apps z={z} onChange={refresh} />,
    security: <S.Security z={z} />, analytics: <S.Analytics z={z} />, settings: <S.Settings z={z} />,
  }[section] ?? <S.Overview z={z} />;
  return (
    <div>
      <PageHeader title={section === "overview" ? z.name : TITLES[section]} badges={<><Status ok>Active</Status><Verdict>{{ owner: "Owner", operator: "Operator", viewer: "View only (demo)" }[z.role] ?? z.role}</Verdict></>}
        description={section !== "overview" ? z.name : z.readonly ? "Demo name: every account's agents and what Agentflare allowed or blocked for them. View only; you can manage only your own agents." : "Agents under this name, and what Agentflare allowed or blocked for them."} />
      {body}
    </div>
  );
}
