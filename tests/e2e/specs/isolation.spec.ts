/**
 * 运行时隔离回归（P1.3 / 复审）：真实浏览器只允许访问**本轮** Next 与临时 PB 的确切地址。
 *
 * 网络守卫已提取为 `support/fixtures.ts` 的自动 fixture，对所有 E2E 生效；
 * 本规格断言守卫数据，并额外验证"页面级宽泛路由 + 共享守卫共存"时第三端口仍被阻断。
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "../support/fixtures";

const PB_HOST = new URL(process.env.E2E_PB_URL ?? "http://127.0.0.1:18090").host;

test.describe("E2E 运行时隔离", () => {
  test("浏览器业务请求只访问本轮 PB/Next，不触真实数据库/付费通道", async ({ page, network }) => {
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

    // 至少一次真实 PB 请求（不是纯静态/mock 假绿）
    expect([...network.hosts]).toContain(PB_HOST);
    expect(network.offenders).toEqual([]);
    expect(new URL(page.url()).hostname).toBe("127.0.0.1");
  });

  test("页面级宽泛路由与共享守卫共存时，第三端口越界请求仍被阻断", async ({ page, network }) => {
    let hits = 0;
    const server = createServer((_request, response) => {
      hits += 1;
      response.end("should-not-be-reached");
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const port = (server.address() as AddressInfo).port;
    const outsider = `http://127.0.0.1:${port}/should-not-be-reached`;

    try {
      // 模拟现有页面级用例：宽泛 **/* + fallback，最终必须落回共享守卫
      await page.route("**/*", (route) => route.fallback());
      await page.goto("/");
      await expect(page.locator("main.lm-main")).toBeVisible();

      const result = await page.evaluate(async (url) => {
        try {
          await fetch(url, { mode: "no-cors" });
          return "allowed";
        } catch {
          return "blocked";
        }
      }, outsider);

      expect(result).toBe("blocked");
      await expect.poll(() => network.offenders.some((url) => url === outsider)).toBe(true);
      expect(network.consumeOffenders()).toContain(outsider);
      expect(hits).toBe(0); // 真的没出网，而不只是记录了越界
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
