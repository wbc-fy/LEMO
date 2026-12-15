import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { snapshotSchema } from "./modelSync";

// 访客请求只读取已落盘快照，不能触发抓取或指定地址。
export async function modelSnapshot() {
  const file = process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock" ? "mock.json" : "pb.json";
  try {
    const data = await readFile(resolve(process.env.LEMO_SYNC_DIR || ".model-sync", file), "utf8");
    return snapshotSchema.parse(JSON.parse(data));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("采集快照读取失败，保留基础资料");
    return { news: [], products: [] };
  }
}
