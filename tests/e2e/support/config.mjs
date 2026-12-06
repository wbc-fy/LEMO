/**
 * 浏览器 E2E 的固定端口与路径（P2 最后一项）。
 *
 * 端口刻意避开用户本机的 :3000（next dev）与 :8090（本地 PB）：
 *   web 13100 / PB 18090。E2E 永远起自己的临时 PB + 生产构建的 Next，
 *   不碰用户正在运行的一键启动实例。
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

export const e2eDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const repoRoot = path.resolve(e2eDir, "../..");

export const host = "127.0.0.1";
export const pbPort = Number(process.env.E2E_PB_PORT || 18090);
export const webPort = Number(process.env.E2E_WEB_PORT || 13100);
export const pbUrl = `http://${host}:${pbPort}`;
export const webUrl = `http://${host}:${webPort}`;

export const artifactsDir = path.join(repoRoot, "e2e-artifacts");
export const resultsDir = path.join(repoRoot, "test-results");
