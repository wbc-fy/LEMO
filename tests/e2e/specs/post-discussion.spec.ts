import { expect, test } from "@playwright/test";
import { loginAs, settleFrames } from "../support/helpers";
import { state } from "../support/state";

test("帖子讨论：根评论、楼中楼、按目标暂存草稿和两端点击命中", async ({ page }) => {
  await loginAs(page, state.accounts.bob);
  const failedChunks: string[] = [];
  page.on("response", response => {
    if (response.url().includes("/_next/static/chunks/") && !response.ok()) failedChunks.push(response.url());
  });
  await page.goto("/posts/" + state.posts.search.legacyId);
  await page.waitForFunction(() => "next" in window);
  expect(failedChunks).toEqual([]);
  const editor = page.getByLabel("评论输入框");
  const dock = page.locator(".lm-qreply");
  const thread = page.locator("#lm-comments");
  const root = thread.locator(".lm-cmt__item").filter({ hasText: "这个配色怎么调" });
  const send = async (text: string) => {
    await editor.fill(text);
    await dock.getByRole("button", { name: "发送", exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(thread.getByText(text, { exact: true })).toBeVisible();
  };
  await expect(thread.getByRole("link", { name: "查看 " + state.accounts.bob.name + " 的主页" })).toHaveCount(1);
  await expect(thread.getByText("正在加载评论…")).toHaveCount(0);
  await expect(thread).toHaveCount(1);
  await thread.locator(".lm-cmt__prompttext").click();
  await send("这个配色怎么调");
  const reply = root.getByRole("button", { name: "回复", exact: true }).first();
  await reply.click();
  await send("底色用了灰色");
  const child = root.locator(".lm-cmt__reply").first();
  await child.getByRole("button", { name: "回复", exact: true }).click();
  await expect(dock.locator(".lm-qreply__quote")).toHaveText("底色用了灰色");
  await editor.fill("测试草稿");
  await dock.getByRole("button", { name: "收起" }).click();
  await reply.click();
  await expect(editor).toHaveValue("");
  await send("加了一点白色");
  await child.getByRole("button", { name: "回复", exact: true }).click();
  await expect(editor).toHaveValue("测试草稿");
  await expect(editor).toBeFocused();
  await expect(editor).toHaveJSProperty("selectionStart", "测试草稿".length);
  await dock.getByRole("button", { name: "表情", exact: true }).click();
  await dock.getByRole("button", { name: "😂" }).click();
  await expect(editor).toHaveValue("测试草稿😂");
  await editor.press("Home");
  await dock.getByRole("button", { name: "🥰" }).click();
  await expect(editor).toHaveValue("🥰测试草稿😂");
  await send("最后做了消光");
  await expect(root.locator(".lm-cmt__reply")).toHaveCount(3);
  await root.getByRole("button", { name: "收起回复" }).click();
  await expect(root.locator(".lm-cmt__reply")).toHaveCount(2);
  await root.getByRole("button", { name: "展开 1 条回复" }).click();

  await thread.locator(".lm-cmt__prompttext").click();
  await send("肩甲边缘的旧化很自然，尤其是转角和刻线附近。请问渗线之前有先喷一层光油吗？");
  const nextFloor = thread.locator(".lm-cmt__item").filter({ hasText: "肩甲边缘" });
  await expect(nextFloor).toHaveCSS("border-top-style", "solid");
  await expect(thread.locator('[data-fresh="true"]')).toHaveCount(0);
  for (const width of [320, 390, 959, 960, 1366]) {
    await page.setViewportSize({ width, height: 740 });
    await dock.getByRole("button", { name: /条评论$/ }).click();
    await settleFrames(page);
    const sort = width < 960 ? thread.getByLabel("评论排序与筛选")
      : page.locator(".lm-posttabs").getByRole("button", { name: "按热度" });
    await expect.poll(() => sort.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    if (width === 390 || width === 1366 || width === 320) {
      await page.screenshot({ path: test.info().outputPath("discussion-" + width + ".png") });
    }
    // 短回复最多占两行（含操作行），保留触摸范围，并与下一楼明确分开。
    const metrics = await child.evaluate(el => ({
      height: el.getBoundingClientRect().height,
      hit: el.querySelector(".lm-cmt__replybtn")!.getBoundingClientRect().height,
      group: getComputedStyle(el.parentElement!).backgroundColor,
    }));
    expect(metrics.height).toBeLessThan(80);
    expect(metrics.hit).toBeGreaterThanOrEqual(44);
    expect(metrics.group).not.toBe("rgba(0, 0, 0, 0)");
    await expect(child.getByLabel("点赞", { exact: true })).toBeVisible();
    await child.getByLabel("表情回应").click({ trial: true });
    expect(await child.locator(".lm-cmt__meta").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await child.getByRole("button", { name: "回复", exact: true }).click();
  await expect(dock.locator(".lm-qreply__quote")).toHaveText("底色用了灰色");
  await page.screenshot({ path: test.info().outputPath("composer.png") });
  await editor.press("Escape");
  const actions = child.getByRole("button", { name: "评论操作" });
  await actions.click();
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
  await expect(actions).toBeFocused();
  await child.getByLabel("点赞", { exact: true }).click();
  await expect(child.getByLabel("取消点赞")).toBeVisible();
  await child.getByLabel("表情回应").click();
  await child.getByRole("menuitem", { name: "👍" }).click();
  await expect(child.getByLabel("👍 1 人")).toBeVisible();
  await child.getByLabel("表情回应").click();
  await child.getByRole("menuitem", { name: "小乐表情" }).click();
  await expect(page.getByRole("group", { name: "小乐表情" }).getByRole("button")).toHaveCount(16);
  const saved = page.waitForResponse(r => r.request().method() === "POST" &&
    r.url().includes("/collections/comment_reactions/records") && r.request().postData()?.includes("小乐·太帅了") === true);
  await page.getByRole("button", { name: "小乐·太帅了" }).click();
  expect((await saved).status()).toBe(200);
  const sticker = child.getByRole("button", { name: "[小乐·太帅了] 1 人" });
  await expect(sticker).toHaveAttribute("aria-pressed", "true");
  await expect(sticker.locator("img")).toBeVisible();
  await page.reload();
  await expect(sticker).toHaveAttribute("aria-pressed", "true");
  const removed = page.waitForResponse(r => r.request().method() === "DELETE" &&
    r.url().includes("/collections/comment_reactions/records/"));
  await sticker.click();
  expect((await removed).status()).toBe(204);
  await expect(sticker).toHaveCount(0);
  await page.reload();
  await expect(sticker).toHaveCount(0);
  await expect(child.getByLabel("取消点赞")).toBeVisible();
  await expect(root.getByRole("button", { name: "展开 1 条回复" })).toBeVisible();
  await expect(child.getByLabel("👍 1 人")).toBeVisible();
});

test("帖子讨论：访客能重试读取、筛选和返回登录入口", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const records = "**/api/collections/comments/records?**";
  await page.route(records, route => route.fulfill({ status: 503, json: { message: "暂时不可用" } }));
  await page.goto("/posts/" + state.posts.search.legacyId);
  const thread = page.locator("#lm-comments");
  await expect(thread.getByRole("link", { name: "登录后参与讨论" })).toBeVisible();
  const retry = thread.getByRole("button", { name: "加载失败，重试" });
  await expect(retry).toBeVisible();
  await page.unroute(records);
  await retry.click();
  await expect(thread.getByText("加载失败，重试")).toHaveCount(0);
  await page.locator(".lm-qreply__cluster button").last().click();
  await thread.getByRole("button", { name: "评论排序与筛选" }).click();
  await thread.getByRole("menuitemcheckbox", { name: "只看作者" }).click();
  await thread.getByRole("button", { name: "恢复默认" }).click();
  const login = page.getByRole("link", { name: "登录评论", exact: true });
  await expect(login).toHaveAttribute("href", "/login?returnTo=" + encodeURIComponent("/posts/" + state.posts.search.legacyId));
  expect(await login.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
});

for (const isKit of [true, false]) {
  test("帖子讨论：" + (isKit ? "模型" : "站内改件") + "详情的评论和回复", async ({ page }) => {
    await loginAs(page, state.accounts.bob);
    const path = isKit ? "/kits/gallerykit00001" : "/mod-parts/" + state.parts.search.id;
    const thread = page.locator("#lm-comments");
    const editor = page.getByLabel("评论输入框");
    const root = thread.locator(".lm-cmt__item").filter({ hasText: "这套组合如何" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await page.waitForFunction(() => "next" in window);
    await expect(thread.getByRole("link", { name: "查看 " + state.accounts.bob.name + " 的主页" })).toHaveCount(1);
    await page.locator('a[href="#lm-comments"]').first().click();
    await thread.locator(".lm-cmt__prompttext").click();
    await editor.fill("这套组合如何");
    await expect(page.locator(isKit ? ".lm-bottomnav" : ".lm-v31-work-actions")).toBeHidden();
    const send = page.locator(".lm-qreply").getByRole("button", { name: "发送", exact: true });
    await send.click();
    await expect(root).toBeVisible();
    await root.getByRole("button", { name: "回复", exact: true }).first().click();
    await editor.fill("素组效果很好");
    await send.click();
    await expect(root.locator(".lm-cmt__reply")).toContainText("素组效果很好");
    await expect(page.locator(".lm-qreply")).toHaveCount(0);
    await settleFrames(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(isKit ? "kit.png" : "part.png") });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.reload();
    await expect(root.locator(".lm-cmt__reply")).toContainText("素组效果很好");
    await expect(page.getByRole("button", { name: "只看作者" })).toHaveCount(isKit ? 0 : 1);
    await page.getByRole("button", { name: "最新优先" }).click();
    await root.locator(".lm-cmt__reply").getByRole("button", { name: "回复", exact: true }).click();
    await expect(editor).toBeFocused();
    await expect(page.locator(".lm-qreply__quote")).toHaveText("素组效果很好");
    await page.screenshot({ path: test.info().outputPath(isKit ? "kit-desktop.png" : "part-desktop.png") });
  });
}
