import path from "node:path";

import { expect, test } from "../support/fixtures";
import { loginAs } from "../support/helpers";
import { state } from "../support/state";

/**
 * P2-E 引用展示（真实 Next + 临时 PB + 历史里的 citations）。
 *
 * 覆盖：首屏无知识请求、默认收起、展开一条/多条来源、正文 [S1] 关联、
 * 移动端滚动/点击/长文本、桌面与移动端截图。
 */

async function openSeededAgent(page: import("@playwright/test").Page) {
  await loginAs(page, state.accounts.alice);
  await page.goto("/agent");
  const mobile = (page.viewportSize()?.width ?? 1280) < 960;
  if (mobile) await page.getByRole("button", { name: "历史会话" }).click();
  const item = page.getByRole("button", { name: state.agent.title, exact: true });
  await expect(item).toBeVisible({ timeout: 20_000 });
  await item.click();
  await expect(page.getByText(state.agent.answer)).toBeVisible({ timeout: 20_000 });
}

async function expectCitationArea(
  page: import("@playwright/test").Page,
  screenshotName: string,
  expectScrollable: boolean,
) {
  const toggle = page.getByRole("button", { name: /回答依据/ });
  await expect(toggle).toBeVisible();
  await expect(page.locator(".lm-agentcites__item")).toHaveCount(0);
  const base = screenshotName.replace(/\.png$/, "");
  await page.screenshot({ path: path.join(process.cwd(), "e2e-artifacts", `${base}-collapsed.png`) });

  await toggle.click();
  const cards = page.locator(".lm-agentcites__item");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText("发布笔记");
  await expect(cards.nth(0)).toContainText("图片数量");
  await expect(cards.nth(0)).toContainText("单帖最多 9 张图。");
  /* 历史里的伪造标题/外链不会出现 */
  await expect(page.getByText("客户端伪造标题会被重建")).toHaveCount(0);
  await expect(cards.nth(0).getByRole("link", { name: "打开帮助页面" })).toHaveAttribute("href", "/help");

  /* R2 真实历史 API 撤权回归：存储里有 S3 撤权来源，接口只返回当前授权的 S1/S2。 */
  await expect(page.getByText("撤权摘录不可展示。")).toHaveCount(0);
  const token = await page.evaluate(() => {
    const raw = localStorage.getItem("lemo.pb.auth");
    try {
      return raw ? String((JSON.parse(raw) as { token?: unknown }).token ?? "") : "";
    } catch {
      return "";
    }
  });
  const historyResponse = await page.request.get(`/api/agent/history?id=${state.agent.conversationId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(historyResponse.status()).toBe(200);
  const historyBody = (await historyResponse.json()) as {
    messages: { role: string; citations: { sourceId: string; excerpt: string }[] }[];
  };
  const assistant = historyBody.messages.find((message) => message.role === "assistant");
  expect(assistant?.citations.map((item) => item.sourceId)).toEqual([
    "docs/help/publish-note.md",
    "docs/help/tools.md",
  ]);
  expect(JSON.stringify(historyBody)).not.toContain("docs/help/revoked.md");
  expect(JSON.stringify(historyBody)).not.toContain("撤权摘录不可展示");

  /* 收起后点正文 marker：自动展开并定位到对应来源 */
  await toggle.click();
  await expect(cards).toHaveCount(0);
  await page.getByRole("button", { name: "查看来源 S2" }).click();
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toHaveClass(/lm-agentcites__item--active/);
  await expect(cards.nth(1)).toBeInViewport();

  /* 长摘录换行、无横向溢出；消息区可滚动 */
  await expect(cards.nth(1)).toContainText("工具箱在底部导航。");
  const layout = await page.evaluate(() => {
    const body = document.querySelector(".lm-agentbody") as HTMLElement | null;
    return {
      noHorizontalOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      scrollable: !!body && body.scrollHeight > body.clientHeight,
    };
  });
  expect(layout.noHorizontalOverflow).toBe(true);
  if (expectScrollable) expect(layout.scrollable).toBe(true);

  await page.screenshot({ path: path.join(process.cwd(), "e2e-artifacts", `${base}-expanded.png`), fullPage: false });
}

test.describe("P2-E 引用展示 · 桌面", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("桌面：默认收起、展开、marker 关联与长文本", async ({ page, network }) => {
    await openSeededAgent(page);
    const knowledgeRequests = network.requests.filter((url) =>
      /knowledge|\/v1\/retrieve|\/healthz|:8091/.test(url),
    );
    expect(knowledgeRequests).toEqual([]);
    await expectCitationArea(page, "p2e-citations-desktop.png", false);
  });
});

for (const viewport of [
  { name: "iphone-390", width: 390, height: 844 },
  { name: "android-412", width: 412, height: 915 },
]) {
  test.describe(`P2-E 引用展示 · ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test(`${viewport.name}：滚动、展开、点击与长文本布局`, async ({ page, network }) => {
      await openSeededAgent(page);
      const knowledgeRequests = network.requests.filter((url) =>
        /knowledge|\/v1\/retrieve|\/healthz|:8091/.test(url),
      );
      expect(knowledgeRequests).toEqual([]);
      await expectCitationArea(page, `p2e-citations-${viewport.name}.png`, true);
    });
  });
}

for (const width of [390, 1280]) {
  test(`回答依据在当前窗口打开模型，返回保留对话 · ${width}`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    // 仅替换历史中的来源，详情页使用本轮临时库的真实模型。
    await page.route("**/api/agent/history?id=" + state.agent.conversationId, async route => {
      const response = await route.fetch();
      const body = await response.json();
      const answer = body.messages.find((m: { role: string }) => m.role === "assistant");
      answer.citations = [{
        marker: "S1", section: "模型档案", title: "图库测试机甲",
        excerpt: "测试工坊", href: "/kits/gallerykit00001", sourceId: "kits/gallerykit00001",
      }];
      await route.fulfill({ response, json: body });
    });
    const cdp = await context.newCDPSession(page);
    const chunks: number[] = [];
    await cdp.send("Network.enable");
    cdp.on("Network.responseReceived", ({ response }) => {
      if (response.url.includes("/_next/static/")) chunks.push(response.status);
    });
    await openSeededAgent(page);
    await page.waitForFunction(() => "next" in window);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(status => status === 200)).toBe(true);
    await cdp.detach();
    await page.getByRole("button", { name: /回答依据/ }).click();
    const opened: string[] = [];
    context.on("page", tab => opened.push(tab.url()));
    await page.getByRole("link", { name: "查看模型资料" }).click();
    await expect(page).toHaveURL(/\/kits\/gallerykit00001$/);
    await expect(page.getByText("图片署名 · 乐模测试")).toBeVisible();
    await page.getByRole("button", { name: "返回上一页" }).click();
    await expect(page).toHaveURL(/\/agent$/);
    await expect(page.getByText(state.agent.answer)).toBeVisible();
    expect(opened).toEqual([]);
  });
}
