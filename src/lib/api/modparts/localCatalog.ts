import { mockKits } from "../../mock/modparts";
import { kitSchema, parseRows } from "../../schemas";
import type { Kit } from "../../types";

// 仅供显式模拟环境。服务端渲染、离线或快照不可用时仍可浏览内置型号。
export async function localCatalog(): Promise<Kit[]> {
  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_LEMO_BACKEND !== "mock") return mockKits;
  try {
    const response = await fetch("/api/model-sync", { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return mockKits;
    const { kits } = await response.json();
    const added = parseRows(kitSchema, kits).filter(k => !mockKits.some(seed => seed.id === k.id));
    return [...mockKits, ...added];
  } catch { return mockKits; }
}
