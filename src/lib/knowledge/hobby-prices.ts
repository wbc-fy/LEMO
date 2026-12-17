import "server-only";
import {
  currentHour,
  dailyPrices,
  dayStart,
  dateLabel,
  markets,
  platforms,
  type Quote,
} from "../kitPrices";
import { publicBase } from "./public-index";

export type Offer = { cents: number; note: string };

// 和模型详情页共用北京日界、平台与分值口径。只读取本轮候选的公开报价。
export async function offers(ids: string[], signal: AbortSignal) {
  const result = new Map<string, Offer>();
  const now = currentHour();
  const kits = [...new Set(ids.filter((id) => /^[a-z0-9]{15}$/.test(id)))];
  if (!kits.length || kits.length > 40) return result;
  const params = new URLSearchParams({
    fields: "kit,hour,jd,taobao,pinduoduo",
    filter:
      "hour >= " +
      dayStart(now) +
      " && (" +
      kits.map((id) => 'kit="' + id + '"').join(" || ") +
      ")",
    perPage: "1000",
  });
  try {
    const r = await fetch(
      publicBase() + "/api/collections/kit_prices/records?" + params,
      {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(1400)]),
      },
    );
    if (!r.ok) return result;
    const { items, totalPages } = await r.json();
    if (totalPages > 1 || !Array.isArray(items)) return result;
    const valid = items.filter(
      (q: Quote) =>
        kits.includes(q?.kit) &&
        Number.isSafeInteger(q.hour) &&
        q.hour >= dayStart(now),
    );
    for (const row of dailyPrices(valid, now)) {
      const best = platforms
        .filter((m) => row[m] > 0)
        .sort((a, b) => row[a] - row[b])[0];
      if (best)
        result.set(row.kit, {
          cents: row[best],
          note:
            dateLabel(now) +
            " 平台日低价 " +
            markets[best] +
            " " +
            (row[best] / 100).toFixed(2) +
            " 元（非到手价）",
        });
    }
  } catch {
    signal.throwIfAborted();
  }
  return result;
}
