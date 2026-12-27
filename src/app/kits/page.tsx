import { preload } from "react-dom";
import { apiConfig } from "@/lib/config";
import { catalogPreload, catalogUrl } from "@/lib/kitCatalog";
import { Library } from "@/features/kits/Library";

export default async function KitsPage({ searchParams }: { searchParams: Promise<{ request?: string; trend?: string }> }) {
  const { request, trend } = await searchParams;
  if (request === undefined && trend === undefined && apiConfig.backend !== "mock") preload(catalogUrl, catalogPreload);
  return <Library request={typeof request === "string" ? request.slice(0,80) : undefined} />;
}
