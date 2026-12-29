/**
 * 所有 E2E 共享的自动网络守卫（复审 P1.3）。
 *
 * 每个测试开始前安装，结束后自动断言：
 *   - 浏览器 HTTP(S) 只允许访问**本轮** Next 与临时 PocketBase 的确切 origin；
 *   - WebSocket（PB realtime / Next HMR）同样只允许回环的 PB origin；
 *   - 其他任何地址一律 abort 并计入 offenders —— 用例通过但访问了外部服务也会失败。
 *
 * 地址来自编排器注入的 E2E_BASE_URL / E2E_PB_URL（PB 端口每轮动态），
 * 不在这里假设 18090 或任何生产域名。
 */
import { test as base, expect } from "@playwright/test";

const WEB_ORIGIN = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:13100").origin;
const PB_ORIGIN = new URL(process.env.E2E_PB_URL ?? "http://127.0.0.1:18090").origin;
const ALLOWED = new Set([WEB_ORIGIN, PB_ORIGIN]);
// 双版用例仅允许编排器实际启动的第三个回环源。
if (process.env.E2E_EDITIONS === "1" && process.env.E2E_COMMUNITY_URL) {
  const url = new URL(process.env.E2E_COMMUNITY_URL);
  if (url.protocol !== "http:" || url.hostname !== "localhost" || !url.port || url.origin !== process.env.E2E_COMMUNITY_URL)
    throw Error("国际社区测试只能访问当前回环实例");
  ALLOWED.add(url.origin);
  if (process.env.E2E_SHARED_ACCOUNT === "1") {
    const site = new URL(process.env.E2E_SITE_PB ?? "");
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(site.origin) || site.origin !== process.env.E2E_SITE_PB || ALLOWED.has(site.origin))
      throw Error("共享账号只能使用独立的回环 PB");
    ALLOWED.add(site.origin);
  }
}

export interface NetworkGuard {
  /** 越界请求（含被 abort 的 URL）；必须为空 */
  offenders: string[];
  /** 实际访问过的 host:port（用于断言真实数据面确实被访问） */
  hosts: Set<string>;
  /** 允许访问的完整请求 URL 列表（调试用） */
  requests: string[];
  /** 取走并清空 offenders：仅用于"故意越界、断言已被阻断"的守卫自测 */
  consumeOffenders(): string[];
}

function parsed(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export const test = base.extend<{ network: NetworkGuard }>({
  network: [
    async ({ context }, use) => {
      const guard: NetworkGuard = {
        offenders: [],
        hosts: new Set(),
        requests: [],
        consumeOffenders() {
          const taken = guard.offenders;
          guard.offenders = [];
          return taken;
        },
      };

      await context.route("**/*", async (route) => {
        const raw = route.request().url();
        const url = parsed(raw);
        if (!url) {
          guard.offenders.push(raw);
          await route.abort("blockedbyclient");
          return;
        }
        if (url.protocol === "data:" || url.protocol === "blob:") {
          await route.continue();
          return;
        }
        if (ALLOWED.has(url.origin)) {
          guard.hosts.add(url.host);
          guard.requests.push(raw);
          await route.continue();
          return;
        }
        guard.offenders.push(raw);
        await route.abort("blockedbyclient");
      });

      await context.routeWebSocket("**/*", async (socket) => {
        const raw = socket.url();
        const url = parsed(raw);
        const httpOrigin = url ? url.origin.replace(/^ws(s?):/, "http$1:") : "";
        if (url && (ALLOWED.has(url.origin) || ALLOWED.has(httpOrigin))) {
          guard.hosts.add(url.host);
          await socket.connectToServer();
          return;
        }
        guard.offenders.push(raw);
        await socket.close();
      });

      await use(guard);

      expect(guard.offenders, `E2E 禁止访问本轮隔离服务之外的地址：\n${guard.offenders.join("\n")}`).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
