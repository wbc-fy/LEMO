import { expect, test } from "../support/fixtures";
import { loginAs } from "../support/helpers";
import { state } from "../support/state";

test("刷新时对话脚本晚到，外层可先互动并保留原有对话节点", async ({ page }) => {
  const errors: string[] = [];
  const chunks: number[] = [];
  await loginAs(page, state.accounts.alice);
  await page.route("**/api/agent/state", route =>
    route.fulfill({ json: { ok: true, enabled: true, exp: 0 } }),
  );
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/agent");
  const field = page.getByLabel("向小乐提问");
  await expect(field).toBeVisible();

  page.on("response", response => {
    if (response.url().includes("/_next/static/")) chunks.push(response.status());
  });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let held = false;
  await page.route("**/app/agent/page-*.js", async route => {
    held = true;
    await pending;
    await route.fallback();
  });
  try {
    await page.reload({ waitUntil: "commit" });
    await expect.poll(() => held).toBe(true);
    await page.waitForFunction(() => !!Reflect.get(window, "next"));
    const shell = await page.locator(".lm-agentpage").elementHandle();
    await expect(page.locator(".lm-mascot__pet")).toBeVisible();
    await expect(field).toHaveCount(0);
    release();
    await expect(field).toBeVisible();
    expect(await shell.evaluate(el => el.isConnected)).toBe(true);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(status => status === 200 || status === 304)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    release();
  }
});

test("小乐个人工具：偏好真实保存并清除，附件仅随下一次发送", async ({
  page,
}) => {
  test.setTimeout(90000);
  const chunks: number[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/")) chunks.push(r.status());
  });
  await loginAs(page, state.accounts.alice);
  // 临时 PB 真实读写。浏览器仅模拟通道可用与聊天回包，不请求任何模型。
  await page.route("**/api/agent/state", (route) =>
    route.fulfill({ json: { ok: true, enabled: true, exp: 0 } }),
  );
  const sent: { image?: string; cabinet?: { keyword: string } }[] = [];
  await page.route("**/api/agent/chat", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'event: text_delta\ndata: {"text":"收到测试问题"}\n\nevent: done\ndata: {"messageId":"testabcdefghijk"}\n\n',
    });
  });
  await page.goto("/agent");
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const field = page.getByLabel("向小乐提问");
  await expect(field).toBeVisible();
  expect(await page.evaluate(() => !!Reflect.get(window, "next"))).toBeTruthy();
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks.every((s) => s === 200 || s === 304)).toBeTruthy();
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: width === 360 ? 600 : 800 });
    await expect(btn("我的展柜")).toBeInViewport();
    await expect(btn("识图")).toBeInViewport();
    await expect(btn("偏好")).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    const tool = btn("我的展柜");
    const touch = (type: string, x = 0) =>
      tool.dispatchEvent(type, {
        pointerType: "touch",
        isPrimary: true,
        pointerId: 9,
        clientX: x,
      });
    const paint = () =>
      tool.evaluate((node) => {
        const s = getComputedStyle(node);
        return [s.background, s.opacity, s.boxShadow, s.width, s.height];
      });
    const before = await paint();
    await touch("pointerdown");
    await expect(tool).toHaveCSS("scale", "0.98");
    expect(await paint()).toEqual(before);
    await touch("pointermove", 30);
    await touch("pointercancel");
    await expect(tool).not.toHaveAttribute("data-lm-pressed", "");
    await expect(dialog).toBeHidden();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await touch("pointerdown");
    await expect(tool).toHaveCSS("scale", "1");
    await touch("pointerup");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await tool.click();
    await expect(dialog.getByLabel("筛选藏品", { exact: false })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  await page.setViewportSize({ width: 390, height: 790 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await field.fill("记住我喜欢 MG 拼装");
  await btn("发送").click();
  await expect(dialog.getByLabel("我的模玩偏好")).toHaveValue("我喜欢 MG 拼装");
  expect(sent).toHaveLength(0);
  await btn("保存偏好").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await btn("偏好").click();
  await expect(dialog.getByLabel("我的模玩偏好")).toHaveValue("我喜欢 MG 拼装");
  await btn("清除偏好").click();
  await btn("确认清除").click();
  await expect(dialog).toBeHidden();
  await btn("偏好").click();
  await expect(dialog.getByLabel("我的模玩偏好")).toBeEnabled();
  await expect(dialog.getByLabel("我的模玩偏好")).toHaveValue("");
  await page.keyboard.press("Escape");
  await btn("我的展柜").click();
  await dialog.getByLabel("筛选藏品", { exact: false }).fill("自由");
  await btn("仅本次读取").click();
  await btn("识图").click();
  const data = await page.evaluate(() => {
    const el = document.createElement("canvas");
    el.width = 128;
    el.height = 128;
    return el.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("选择模型照片").setInputFiles({
    name: "kit.png",
    mimeType: "image/png",
    buffer: Buffer.from(data, "base64"),
  });
  await expect(dialog.getByAltText("待识别模型")).toBeVisible();
  await btn("附到本次提问").click();
  await field.fill("我的展柜里有这款吗？");
  await btn("发送").click();
  await expect(page.getByText("收到测试问题", { exact: true })).toBeVisible();
  expect(sent[0].image).toMatch(/^data:image\/jpeg;base64,/);
  expect(sent[0].cabinet).toEqual({ keyword: "自由" });
  await field.fill("谢谢");
  await btn("发送").click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].cabinet).toBeUndefined();
  expect(sent[1].image).toBeUndefined();
  expect(errors).toEqual([]);
});
