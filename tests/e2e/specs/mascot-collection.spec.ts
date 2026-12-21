import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("小乐气泡不改变展柜与详情布局", async ({ page }) => {
  const broken: string[] = [];
  page.on("response", r => {
    if (r.url().includes("/_next/static/") && r.status() >= 400) broken.push(r.url());
  });
  await loginAs(page, state.accounts.alice);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/kits/gallerykit00001");
  await page.waitForFunction(() => "next" in window);
  expect(broken).toEqual([]);
  await page.locator(".lm-mascot__pet").click();
  await expect(page.locator(".lm-mascot__bubbletext")).toContainText("图库测试机甲");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/cabinet");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await page.locator("#item-name").fill("拼装抽签测试");
  await page.getByRole("button", { name: "仅自己可见", exact: true }).click();
  await page.locator("#item-note").fill("不要转述这段话");
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  const bubble = page.locator(".lm-mascot__bubble--hint");
  await expect(bubble).toHaveText("欢迎「拼装抽签测试」入柜！");
  const pet = page.locator(".lm-mascot__img");
  await expect(pet).toHaveAttribute("data-mood", "greet");
  await expect(bubble).toHaveCSS("pointer-events", "none");
  await expect(page.getByText(/小乐帮我抽/)).toHaveCount(0);
  await expect(bubble).toHaveCount(0);
  await expect(pet).toHaveAttribute("data-mood", "idle");
  await page.getByRole("button", { name: "藏品 拼装抽签测试", exact: true }).press("Enter");
  await expect(page.getByRole("dialog", { name: "藏品详情" })).toBeVisible();
  await expect(page.getByRole("button", { name: "小乐点评" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const tools = page.getByRole("group", { name: "藏品浏览工具" });
  await page.evaluate(() => localStorage.setItem("lemo.mascot.enabled", "0"));
  await page.reload();
  await tools.getByRole("button", { name: "筛选", exact: true }).click();
  const filters = page.getByRole("dialog", { name: "筛选藏品" });
  await filters.getByRole("button", { name: "堆积中" }).click();
  await filters.getByRole("button", { name: /查看.*件藏品/ }).click();
  await expect(page.getByRole("button", { name: "今天拼什么", exact: true })).toBeVisible();
  expect(broken).toEqual([]);
});
