import { pb } from "../../pocketbase";
import { publicFitsSchema } from "../../schemas";
import type { PublicPartFit } from "../../types";

type Query = { partId: string; kitId?: never } | { kitId: string; partId?: never };

/** 不走 mock、本地展柜或知识索引。每一页在 PB 上重新校验公开状态。 */
export async function queryPartFits(query: Query, page = 1): Promise<{
  items: PublicPartFit[]; hasMore: boolean;
} | null> {
  try {
    const response = await pb().send("/api/lemo/part-fits/query", {
      method: "POST", body: { ...query, page }, requestKey: null, cache: "no-store",
    });
    const result = publicFitsSchema.parse(response);
    if (result.items.some((row) => query.partId ? row.partId !== query.partId : row.kitId !== query.kitId)) return null;
    return result;
  } catch {
    return null;
  }
}
