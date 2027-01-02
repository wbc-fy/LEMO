import { pocketBuild } from "@/lib/pocketBuild";
import { businessApi } from "@/lib/edition/business";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { mockKits } from "../../mock/modparts";
import { kitSchema, parseRows } from "../../schemas";
import type { Kit } from "../../types";

// 仅供显式模拟环境。服务端渲染、离线或快照不可用时仍可浏览内置型号。
export async function localCatalog(strict = false): Promise<Kit[]> {
  if (pocketBuild || typeof window === "undefined" || process.env.NEXT_PUBLIC_LEMO_BACKEND !== "mock") return mockKits;
  try {
    const response = await fetch(businessApi("/api/model-sync"), { signal: timeoutSignal(5000) });
    if (!response.ok) throw new Error("型号快照不可用");
    const { kits } = await response.json();
    const added = parseRows(kitSchema, kits).filter(k => !mockKits.some(seed => seed.id === k.id));
    return [...mockKits, ...added];
  } catch (error) { if (strict) throw error; return mockKits; }
}
