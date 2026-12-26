import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { loginAs, settleFrames, state } from "../support/helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const pick = async (page: Page, caption: string) => {
  await button(page, "表情").click();
  await button(page, "小乐·" + caption).click();
};

async function openComment(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction(() => !!Reflect.get(window, "next"));
  // 帖子首屏在水合时会短暂保留旧节点，等评论区唯一再点击。
  const thread = page.locator("#lm-comments");
  await expect(thread).toHaveCount(1);
  const prompt = thread.locator("button.lm-cmt__prompttext:visible");
  await expect(prompt).toHaveCount(1);
  if (!path.startsWith("/posts/")) await page.locator('a[href="#lm-comments"]').first().click();
  await prompt.click();
}

test.beforeEach(async ({ page }) => {
  const chunks: number[] = [];
  page.on("response", res => {
    if (res.url().includes("/_next/static/chunks/")) chunks.push(res.status());
  });
  // 与帖子讨论规格分开，避免在同一账号的一分钟评论窗口内累计两批写入。
  await loginAs(page, state.accounts.raceOld);
  expect(await page.evaluate(() => !!Reflect.get(window, "next"))).toBe(true);
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks.every(status => status === 200 || status === 304)).toBe(true);
});

test("小乐表情在短屏、触摸和键盘下可选，取消不丢草稿", async ({ page }) => {
  await openComment(page, "/posts/" + state.posts.search.legacyId);
  const input = page.getByLabel("评论输入框");
  const trigger = button(page, "表情");
  const grid = page.getByRole("group", { name: "小乐表情" });
  await input.fill("配色绝了");
  const cdp = await page.context().newCDPSession(page);
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: width === 360 ? 500 : 820 });
    await settleFrames(page);
    const box = (await trigger.boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: typeof point[]) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    const paint = () => trigger.evaluate(el => [el, el.firstElementChild!].map(node => {
      const s = getComputedStyle(node);
      return [s.background, s.opacity, s.boxShadow, s.width, s.height];
    }));
    const before = await paint();
    await touch("touchStart", [point]);
    await expect(trigger).toHaveCSS("scale", "0.98");
    expect(await paint()).toEqual(before);
    await touch("touchMove", [{ ...point, x: point.x + 72 }]);
    await touch("touchEnd", []);
    await expect(grid).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await touch("touchStart", [point]);
    await expect(trigger).toHaveCSS("scale", "1");
    await page.waitForTimeout(610); // 越过长按阈值，松手不应展开
    await touch("touchEnd", []);
    await expect(grid).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await touch("touchStart", [point]);
    await touch("touchEnd", []);
    await expect(grid.getByRole("button")).toHaveCount(16);
    const captions = grid.locator(".lm-sticker text");
    await expect(captions).toHaveCount(16);
    expect(await captions.evaluateAll(nodes => nodes.every(node => getComputedStyle(node).fill === "rgb(255, 255, 255)"))).toBe(true);
    await expect.poll(() => grid.locator("img").evaluateAll(nodes =>
      nodes.every(node => node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0))).toBe(true);
    await expect(button(page, "发送")).toBeInViewport();
    await expect(button(page, "😂")).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await trigger.boundingBox())!.y - box.y)).toBeLessThanOrEqual(1);
    expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("picker-" + width + ".png") });
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(input).toHaveValue("配色绝了");
  }
  await input.evaluate(el => (el as HTMLTextAreaElement).setSelectionRange(2, 4));
  await trigger.press("Enter");
  await expect(button(page, "小乐·太帅了")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("配色[小乐·太帅了]");
  await page.goBack();
  await expect(grid).toHaveCount(0);
  await expect(input).toHaveValue("配色[小乐·太帅了]");
  await input.press("Backspace");
  await expect(input).toHaveValue("配色");
});

test("改件详情在身份确认前点评论，确认后只打开一次并保留配字", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/lemo/self-flags", async route => {
    await gate;
    await route.continue();
  });
  const input = page.getByLabel("评论输入框");
  try {
    await openComment(page, "/mod-parts/" + state.parts.search.id);
    await settleFrames(page);
    await expect(input).toHaveCount(0);
  } finally {
    release();
  }
  await input.fill("这套改件");
  await pick(page, "太帅了");
  await expect(input).toHaveValue("这套改件[小乐·太帅了]");
});

for (const [kind, path, phrase] of [
  ["帖子", "/posts/" + state.posts.search.legacyId, "这套配色"],
  ["模型", "/kits/gallerykit00001", "这个机体"],
  ["改件", "/mod-parts/" + state.parts.search.id, "这套改件"],
]) {
  test("小乐表情写入" + kind + "评论和回复，刷新可见", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openComment(page, path);
    const input = page.getByLabel("评论输入框");
    await input.fill(phrase);
    await pick(page, "太帅了");
    await expect(input).toHaveValue(phrase + "[小乐·太帅了]");
    await button(page, "发送").click();
    const floor = page.locator(".lm-cmt__item").filter({ hasText: phrase });
    await expect(floor.locator(".lm-cmt__text .lm-sticker")).toHaveAccessibleName("小乐·太帅了");
    await floor.getByRole("button", { name: "回复", exact: true }).first().click();
    await pick(page, "求教程");
    await button(page, "发送").click();
    const reply = floor.locator(".lm-cmt__reply .lm-sticker[data-solo]");
    await expect(reply).toHaveAccessibleName("小乐·求教程");
    await page.reload();
    await expect(reply).toBeVisible();
    await floor.scrollIntoViewIfNeeded();
    await floor.screenshot({ path: test.info().outputPath("reply.png") });
  });
}

test("小乐表情可在藏品留言与回复中使用，输入上限不截断表情", async ({ page, request }) => {
  const { alice } = state.accounts;
  const api = process.env.E2E_PB_URL + "/api/collections/";
  const auth = await request.post(api + "users/auth-with-password", {
    data: { identity: alice.handle, password: alice.password },
  });
  const headers = { Authorization: (await auth.json()).token };
  const model = await request.post(api + "owned_models/records", { headers, data: {
    ownerId: alice.id, legacyId: "om_sticker", modelName: "表情测试机", isPublic: true, status: "display",
    addedAt: new Date().toISOString(), cover: { gradient: ["#123456", "#234567"] },
  } });
  expect(model.ok()).toBeTruthy();
  const row = await model.json();
  try {
    await page.setViewportSize({ width: 360, height: 660 });
    await page.goto("/u/" + alice.handle + "/collectibles/om_sticker");
    const book = page.getByRole("region", { name: "藏品留言" });
    await book.getByRole("button", { name: "说点什么…" }).click();
    const field = page.getByLabel("留言内容");
    await field.fill("赞".repeat(298));
    await pick(page, "拿捏了");
    await expect(field).toHaveValue("赞".repeat(298));
    await page.keyboard.press("Escape");
    await field.fill("");
    await pick(page, "好耶");
    await button(page, "发送").click();
    await expect(book.getByRole("img", { name: "小乐·好耶" })).toBeVisible();
    await book.getByRole("button", { name: "回复", exact: true }).click();
    await pick(page, "收到");
    await button(page, "发送").click();
    await expect(book.getByRole("img", { name: "小乐·收到" })).toBeVisible();
  } finally {
    await request.delete(api + "owned_models/records/" + row.id, { headers });
  }
});

test("小乐表情私信持久化，对话使用本地模拟回复", async ({ page }) => {
  await page.goto("/messages/" + state.accounts.alice.id);
  await pick(page, "明天拼");
  await button(page, "发送").click();
  const message = page.locator(".lm-msg-bubble").getByRole("img", { name: "小乐·明天拼" });
  await expect(message).toBeVisible();
  await page.reload();
  await expect(message).toBeVisible();
  await page.route("**/api/agent/state", route => route.fulfill({ json: { ok: true, enabled: true, exp: 0 } }));
  await page.route("**/api/agent/chat", route => route.fulfill({
    contentType: "text/event-stream",
    body: 'event: text_delta\ndata: {"text":"[小乐·来啦]"}\n\nevent: done\ndata: {"messageId":"testabcdefghijk"}\n\n',
  }));
  await page.setViewportSize({ width: 360, height: 568 });
  await page.goto("/agent");
  await pick(page, "零件呢");
  await expect(page.getByLabel("向小乐提问")).toHaveValue("[小乐·零件呢]");
  await expect(button(page, "发送")).toBeInViewport();
  await button(page, "发送").click();
  await expect(page.locator(".lm-agentmsg--user .lm-sticker")).toHaveAccessibleName("小乐·零件呢");
  await expect(page.locator(".lm-agentmsg__text .lm-sticker")).toHaveAccessibleName("小乐·来啦");
});
