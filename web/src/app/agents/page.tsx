"use client";
import { AgentsTable } from "@/components/shared/agents-table";
import { PageHeader } from "@/components/shared/bits";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi } from "@/lib/use-api";
import type { AgentSummary } from "@/lib/types";

export default function AgentsPage() {
  const { data } = useApi<{ agents: AgentSummary[] }>("/api/agents");
  return (
    <div>
      <PageHeader title="Agents" description="Every agent you own, across all your names." />
      <Card className="py-0">{data ? <AgentsTable agents={data.agents} search /> : <div className="grid gap-2 p-4">{[0, 1].map((i) => <Skeleton key={i} className="h-8" />)}</div>}</Card>
    </div>
  );
}
