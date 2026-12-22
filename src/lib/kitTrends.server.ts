import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

// 每日采价计划只导出公开型号 ID。名单缺失或损坏时不按历史报价推断。
const hotKits = z.array(z.string().regex(/^[a-z0-9]{15}$/)).length(100)
  .refine(ids => new Set(ids).size === ids.length);

export async function currentTrends() {
  const directory = process.env.LEMO_PRICE_DIR || ".model-sync/prices";
  const data = await readFile(join(directory, "hot-kits.json"), "utf8");
  return hotKits.parse(JSON.parse(data));
}
