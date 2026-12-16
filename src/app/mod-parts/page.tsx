import type { Metadata } from "next";
import { isFitScope } from "@/lib/modPartFits";
import ModPartDiscovery from "@/features/modparts/ModPartDiscovery";

export const metadata: Metadata = { title: "改件市场" };

export default async function ModPartsPage({ searchParams }: { searchParams: Promise<{ kit?: string | string[]; scope?: string | string[] }> }) {
  const { kit, scope } = await searchParams;
  const kitId = typeof kit === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(kit) ? kit : "";
  const fitScope = !kitId && typeof scope === "string" && isFitScope(scope) ? scope : "";
  return <ModPartDiscovery key={kitId || fitScope} kitId={kitId} fitScope={fitScope} />;
}
