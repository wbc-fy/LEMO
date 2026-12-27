import { pb } from "@/lib/pocketbase";
import type { GrowthCounts } from "@/lib/growth";

export function getGrowthCounts() {
  return pb().send<GrowthCounts>("/api/lemo/growth", { method: "GET", requestKey: null });
}

export function recordPetTap() {
  return pb().send<{ total: number; day: string; today: number }>(
    "/api/lemo/agent/pet-tap", { method: "POST", requestKey: null },
  );
}
