import type { Part } from "@/lib/types";
import { computeOverviewLayout as layout, type OverviewLayout } from "@lemo/viewer-3d/overviewLayout";

export type { OverviewLayout };
export const computeOverviewLayout: (parts: Part[]) => OverviewLayout = layout;
