import { test, expect } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";
test("模型标签闭环：玩家补充、管理员采纳、搜索生效、撤销退回", async ({
  page,
}) => {
  const errors: string[] = [];
  const chunks: number[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/chunks/") && r.url().includes(".js"))
      chunks.push(r.status());
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Runtime.enable");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await loginAs(page, state.accounts.alice);
  await page.goto("/kits/gallerykit00001");
  await expect
    .poll(() => page.evaluate(() => !!Reflect.get(window, "next")))
    .toBeTruthy();
  expect(chunks.length).toBeGreaterThan(0);
  expect(
    chunks.every((status) => status === 200 || status === 304),
  ).toBeTruthy();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  await button("补充或纠错").click();
  await dialog.getByLabel("查找标签").fill("白毛");
  await button("白发").press("Enter");
  await button("本体固有").click();
  await dialog.getByRole("button", { name: "图 1", exact: true }).click();
  await dialog.getByLabel("补充说明").fill("核对参考图");
  await dialog.locator(".lm-sheet__handle").click();
  await expect(dialog).toHaveAttribute("data-full", "true");
  // 全屏标记可能先于布局更新，等抽屉到顶再读取手柄坐标。
  await expect
    .poll(() => dialog.evaluate((el) => Math.abs(el.getBoundingClientRect().top)))
    .toBeLessThan(1);
  const grip = dialog.locator(".lm-sheet__handle");
  const rect = (await grip.boundingBox())!;
  await page.mouse.move(rect.x + 12, rect.y + 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + 12, rect.y + 74, { steps: 5 });
  await page.mouse.up();
  await expect(dialog).toHaveAttribute("data-full", "false");
  await expect(dialog.getByLabel("补充说明")).toHaveValue("核对参考图");
  await button("提交纠错").click();
  await expect(page.getByText(/已提交审核，感谢/)).toBeVisible();
  await expect(page.getByText("白发 ✓", { exact: false })).toHaveCount(0);
  await logout(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/admin/kit-tags");
  await page.locator("summary").filter({ hasText: "待处理 1" }).click();
  await button("审核").click();
  await expect(dialog.getByText(/核对参考图/)).toBeVisible();
  await button("采纳").click();
  await expect(page.getByText("已保存 · 采纳")).toBeVisible();
  const id = "gallerykit00001";
  const query = async () =>
    (
      await (
        await page.request.post("/api/search/kits", {
          data: { keyword: "白发", page: 1, brand: "", grade: "", scale: "" },
        })
      ).json()
    ).ids;
  await expect.poll(query).toContain(id);
  await page.getByLabel("搜索模型").fill(id);
  await button("搜索模型").click();
  await expect(button("核对标签")).toHaveCount(1);
  await button("快速质检").click();
  await expect(dialog.getByText(/白发 · 已核验/)).toBeVisible();
  await dialog.locator("summary").filter({ hasText: "最近操作" }).click();
  await button("撤销此操作").click();
  await expect(page.getByText("已保存 · 撤销")).toBeVisible();
  await expect.poll(query).not.toContain(id);
  await expect(
    page.locator("summary").filter({ hasText: "待处理 1" }),
  ).toBeVisible();
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
  }
  expect(errors).toEqual([]);
});
