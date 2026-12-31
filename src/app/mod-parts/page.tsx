import { siteKit, siteLink } from "@lemo/cabinet/links";
import { sharedAccount } from "@/lib/api/core/site-routing";
import CertifiedDesigners from "@/features/modparts/CertifiedDesigners";
import { kitUrl } from "@/lib/kitMarket";
import type { Metadata } from "next";
import { isFitScope } from "@/lib/modPartFits";
import ModPartDiscovery from "@/features/modparts/ModPartDiscovery";

export const metadata: Metadata = { title: "改件市场" };

export default async function ModPartsPage({ searchParams }: { searchParams: Promise<{ channel?: string; kit?: string | string[]; scope?: string | string[] }> }) {
  const { kit, scope, channel } = await searchParams;
  const kitId = typeof kit === "string" && (/^[a-zA-Z0-9_-]{1,64}$/.test(kit) || (sharedAccount && siteKit(kit) && siteLink(kit))) ? kit : "";
  const fitScope = !kitId && typeof scope === "string" && isFitScope(scope) ? scope : "";
  if (channel === "certified") return <CertifiedDesigners discovery={kitUrl(fitScope || kitId)} />;
  return <ModPartDiscovery key={kitId || fitScope} kitId={kitId} fitScope={fitScope} />;
}
