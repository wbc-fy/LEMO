import { businessApi } from "@/lib/edition/business";

export const catalogUrl = businessApi("/api/search/kits?catalog=1");
export const catalogPreload = { as: "fetch", crossOrigin: "anonymous", fetchPriority: "high" } as const;

export * from "@lemo/model-library/kitCatalog";
