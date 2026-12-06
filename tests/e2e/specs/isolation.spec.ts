/**
 * 运行时隔离回归（P1.3）：真实浏览器只允许访问回环地址。
 *
 * 以网络层为判据（而不是"看配置":)）：
 *   - 浏览器发起的所有 HTTP(S) 请求必须落在 127.0.0.1/localhost；
 *   - 任何外部请求会被 abort 并计入 offenders；
 *   - 必须至少有一次真实 PB 数据面请求（证明不是 mock 假绿）；
 *   - WebSocket（PB realtime）同样必须回环。
 */
import { expect, test } from "@playwright/test";
import { isLoopbackUrl } from "../support/env.mjs";

test.describe("E2E 运行时隔离", () => {
  test("浏览器业务请求只访问回环地址，不触真实数据库/付费通道", async ({ page, context }) => {
    const offenders: string[] = [];
    const hosts = new Set<string>();

    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (isLoopbackUrl(url)) {
        hosts.add(new URL(url).host);
        await route.continue();
        return;
      }
      offenders.push(url);
      await route.abort("blockedbyclient");
    });

    page.on("websocket", (socket) => {
      if (!isLoopbackUrl(socket.url())) offenders.push(`WS ${socket.url()}`);
    });

    await page.goto("/");
    await expect(page.locator("main.lm-main")).toBeVisible();

    await page.goto(`/search?q=${encodeURIComponent("星尘")}`);
    await expect(page.getByRole("tab", { name: "笔记" })).toBeVisible();

    await page.goto("/designers");
    await expect(page.locator(".lm-designers__entry").first()).toBeVisible();

    await page.goto("/mod-parts");
    await expect(page.locator("main")).toBeVisible();

    await page.goto("/login");
    await expect(page.getByLabel("用户名 / 邮箱")).toBeVisible();

    // 至少有一次真实 PB 请求（不是纯静态/mock 通过）
    expect([...hosts].some((host) => host === "127.0.0.1:18090" || host === "localhost:18090")).toBe(true);
    expect(offenders).toEqual([]);
    expect(new URL(page.url()).hostname).toBe("127.0.0.1");
  });
});
