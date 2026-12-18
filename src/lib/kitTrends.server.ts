import PocketBase from "pocketbase";
import { currentHour, dayStart, trendIds, type Quote } from "@/lib/kitPrices";
import { publicBase } from "@/lib/knowledge/public-index";

// 只读匿名公开价，所有访客共享同一分钟的查询。失败不缓存。
async function load(now: number) {
  const db = new PocketBase(publicBase());
  const rows = await db.collection("kit_prices").getFullList<Quote>({
    fields: "kit,hour,jd,taobao,pinduoduo", sort: "id", batch: 1000,
    filter: "hour >= " + (dayStart(now) - 89 * 24),
    signal: AbortSignal.timeout(12000), cache: "no-store",
  });
  return trendIds(rows, now);
}

let snapshot: { minute: number; task: Promise<string[]> } | undefined;
export async function currentTrends() {
  const minute = Math.floor(Date.now() / 60000);
  if (snapshot?.minute !== minute) snapshot = { minute, task: load(currentHour()) };
  try {
    return await snapshot.task;
  } catch (error) {
    if (snapshot?.minute === minute) snapshot = undefined;
    throw error;
  }
}
