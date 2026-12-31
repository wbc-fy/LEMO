import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 配对完整站由同目录 compose.yml 复用原 PB。旧命令与旧镜像共用 start.mjs 的互斥检查。
export { createCommunityServer } from "../../international/archive/server.mjs";

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await import("../../international/start.mjs");
}
