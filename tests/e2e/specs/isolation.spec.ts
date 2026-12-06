/**
 * 运行时隔离回归（P1.3）：真实浏览器只允许访问**本轮** Next 与临时 PB 的确切地址。
 *
 * 网络守卫已提取为 `support/fixtures.ts` 的自动 fixture，对所有 E2E 生效；
 * 本规格只负责断言守卫数据：无越界请求、且真实 PB 数据面确实被访问。
 */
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
});
