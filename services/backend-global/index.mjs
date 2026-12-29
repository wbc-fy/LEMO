import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 联验显式传入临时库和模拟服务。命令行复用镜像中同一启动器及其配置检查。
export { createCommunityServer } from "../../international/server.mjs";

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await import("../../international/start.mjs");
}
