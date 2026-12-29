// 宿主机和独立机审容器沿用此命令。打包时保留相对目录并包含
// services/moderation/green-review.mjs 与同目录 green-protocol.mjs。
import { pathToFileURL } from "node:url";
import { main } from "../services/moderation/green-review.mjs";

export { detector, failureKind, once, reviewDelay, run, verdict } from "../services/moderation/green-review.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
