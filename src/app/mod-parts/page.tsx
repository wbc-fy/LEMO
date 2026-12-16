import type { Metadata } from "next";
import ModPartDiscovery from "@/features/modparts/ModPartDiscovery";

export const metadata: Metadata = { title: "改件市场" };

export default async function ModPartsPage({ searchParams }: { searchParams: Promise<{ kit?: string | string[] }> }) {
  const { kit } = await searchParams;
  const kitId = typeof kit === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(kit) ? kit : "";
  return <ModPartDiscovery key={kitId} kitId={kitId} />;
}
