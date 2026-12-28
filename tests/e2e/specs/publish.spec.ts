/**
 * 核心作品业务链路（真实 UI + 真实 PB）：
 * 登录 → /publish 发一篇笔记 → PB 真行落库（抓 POST 响应取 legacyId）→
 * /me/posts 可见 → 详情页标题/正文 → 喜欢写穿 → /me/likes 能找到。
 */
import sharp from "sharp";
import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test.describe("核心作品业务链路", () => {
  test("发布笔记 → 我的笔记 → 详情 → 喜欢 → 我的喜欢", async ({ page }) => {
    await loginAs(page, state.accounts.alice);
    const title = `E2E 发布链路笔记 ${state.runId}`;
    const body = "这是一条 E2E 发布链路正文，验证真实写入与回读。";

    await page.goto("/publish");
    const form = page.locator("form");
    await form.locator(".lm-mpp-presets-toggle").click();
    const preset = form.getByRole("button", { name: "冰川机甲", exact: true });
    await preset.click();
    await expect(preset).toHaveAttribute("aria-pressed", "true");
    await expect(form.locator(".lm-mpp-presets-toggle")).toContainText("冰川机甲");
    await form.getByLabel("标题（必填）").fill(title);
    await form.getByLabel("正文").fill(body);

    await page.getByRole("button", { name: "预览", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "笔记预览" });
    await expect(preview.getByRole("heading", { name: title })).toBeVisible();
    await expect(preview.getByText(body)).toBeVisible();
    await expect(preview.locator(".lm-note-art img")).toHaveAttribute("src", "/note-covers/mecha.webp");
    await preview.getByRole("button", { name: "继续编辑" }).click();
    await expect(form.getByLabel("正文")).toHaveValue(body);

    const createdResponse = page.waitForResponse(
      (res) => res.request().method() === "POST" && res.url().includes("/api/collections/posts/records"),
    );
    await form.getByRole("button", { name: /^创作来源/ }).click();
    await page.getByRole("menuitemradio", { name: "本人原创" }).click();
    await form.getByRole("checkbox", { name: /我有权发布/ }).check();
    await form.getByRole("button", { name: "发布笔记" }).click();
    const response = await createdResponse;
    expect(response.status()).toBe(200);
    const created = (await response.json()) as { id: string; legacyId: string };
    expect(created.legacyId).toBeTruthy();

    // 发布成功回首页
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });

    // 我的笔记：能看到刚发布的标题，且链接指向详情
    await page.goto("/me/posts");
    const entry = page.getByRole("link", { name: new RegExp(title) });
    await expect(entry).toBeVisible();

    // 详情页：标题与正文来自真实 PB 行
    await page.goto(`/posts/${encodeURIComponent(created.legacyId)}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    // 详情页桌面/移动两套 DOM 都渲染正文，取第一个即可（title 的 heading 唯一）
    await expect(page.locator(".lm-note-view__text").first()).toHaveText(body);

    await expect(page.locator(".lm-note-art img").first()).toHaveAttribute("src", "/note-covers/mecha.webp");

    // 喜欢：等真实写穿（POST user_interactions）再离开，避免与服务端竞速
    const likeWrite = page.waitForResponse(
      (res) => res.request().method() === "POST" && res.url().includes("/api/collections/user_interactions/records"),
    );
    await page.getByRole("button", { name: "喜欢", exact: true }).click();
    await expect(page.getByRole("button", { name: "取消喜欢", exact: true })).toBeVisible();
    expect((await likeWrite).status()).toBe(200);

    // 我的喜欢：账号维度回读
    await page.goto("/me/likes");
    await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  });
});

test("多图发布展示上传状态并一次写入封面", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  await page.goto("/publish");
  const form = page.locator("form");
  await form.getByLabel("标题（必填）").fill("多图上传 " + state.runId);
  await form.getByLabel("正文").fill("验证上传回执");
  const images = await Promise.all(["red", "blue"].map(async (background) => ({
    name: background + ".jpg", mimeType: "image/jpeg",
    buffer: await sharp({ create: { width: 320, height: 240, channels: 3, background } }).jpeg().toBuffer(),
  })));
  await form.locator(".lm-mpp-file-input").first().setInputFiles(images);
  await expect(form.getByText(/新图片不存入草稿/)).toBeVisible();
  await expect(form.getByText(/点图设封面/)).toHaveCount(1);
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => { resume = resolve; });
  let patches = 0;
  await page.route("**/api/collections/posts/records/*", async (route) => {
    if (route.request().method() === "PATCH") {
      patches++;
      if (route.request().url().includes("postCoverIndex")) await gate;
    }
    await route.continue();
  });
  const receipt = page.waitForResponse((res) => res.url().includes("postCoverIndex"));
  await form.getByRole("button", { name: /^创作来源/ }).click();
  await page.getByRole("menuitemradio", { name: "本人原创" }).click();
  await form.getByRole("checkbox", { name: /我有权发布/ }).check();
  await form.getByRole("button", { name: "发布笔记" }).click();
  try {
    await expect(page.getByText("图片上传中，请保留当前页面")).toBeVisible();
  } finally {
    resume();
  }
  const record = await (await receipt).json();
  expect(record.photo).toHaveLength(2);
  expect(record.covers[0].photo).toBe(record.photo[0]);
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  expect(patches).toBe(1);
});
