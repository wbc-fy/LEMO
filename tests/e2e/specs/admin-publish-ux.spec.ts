import { expect, test } from "../support/fixtures";
import { loginAs, settleFrames, state } from "../support/helpers";
import type { Page } from "@playwright/test";

const widths = [360, 390, 960, 1280];

async function inspect(page: Page, path: string) {
  const chunks: number[] = [];
  page.on("response", response => {
    if (response.url().includes("/_next/static/") && response.url().endsWith(".js")) chunks.push(response.status());
  });
  await page.goto(path);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(chunks).toContain(200);
  expect(chunks.every(status => status < 400)).toBe(true);
}

async function fit(page: Page, selector: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 360 ? 540 : 810 });
    await settleFrames(page);
    expect(await page.evaluate(query => [document.documentElement, ...document.querySelectorAll(query)]
      .filter(node => node.scrollWidth > node.clientWidth + 1)
      .map(node => node.className), selector)).toEqual([]);
  }
}

test("后台各队列直达、跨队列保留举报筛选，返回保留台账视角", async ({ page }) => {
  await loginAs(page, state.accounts.tagReviewer);
  await inspect(page, "/admin");
  const home = page.locator(".lm-adminhome");
  const back = page.getByRole("button", { name: "返回台账" });
  await expect(home.getByText("审核台账")).toBeVisible();
  await expect(home.getByRole("button", { name: "刷新台账" })).toBeEnabled();
  await fit(page, ".lm-admin-scroll, .lm-adminhome, .lm-adminhome__row");
  await page.setViewportSize({ width: 360, height: 540 });
  const users = home.getByRole("button", { name: "用户管理" });
  await users.scrollIntoViewIfNeeded();
  await settleFrames(page);
  const top = (await users.boundingBox())!.y;
  await users.click();
  await expect(page.locator(".lm-admin-users__identity").first()).toBeVisible();
  await page.goBack();
  await expect(users).toBeInViewport();
  expect(Math.abs((await users.boundingBox())!.y - top)).toBeLessThanOrEqual(1);

  await home.getByRole("button", { name: /举报满 24 小时/ }).click();
  const overdue = page.getByRole("button", { name: "等待满 24 小时" });
  await expect(overdue).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("按处置状态筛选")).toBeInViewport();
  const queues = page.getByRole("navigation", { name: "审核队列" });
  await queues.getByRole("button", { name: "个人信息" }).click();
  await expect(page.getByRole("button", { name: "待办个人信息申请" })).toBeVisible();
  await queues.getByRole("button", { name: "举报" }).click();
  await expect(overdue).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "待办个人信息申请" })).toHaveCount(0);
  await back.click();
  await home.getByRole("button", { name: /今日已处置/ }).click();
  await expect(page.getByRole("tab", { name: "已处置" })).toHaveAttribute("aria-selected", "true");
  await back.click();
  await home.getByRole("button", { name: /待办工单/ }).click();
  await expect(page.getByRole("button", { name: "查看待处理投诉与申诉" })).toBeVisible();
  await back.click();
  await home.getByRole("button", { name: "全站概览" }).click();
  await expect(page.getByRole("group", { name: "全站统计" })).toBeVisible();
  await page.getByRole("button", { name: "发布作者" }).click();
  await fit(page, ".lm-admin-scroll, .lm-admin-block");
  const chart = page.locator(".lm-admin-trend");
  await expect(chart.locator("li")).toHaveCount(14);
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await settleFrames(page);
    const visible = await chart.evaluate(el => {
      el.scrollLeft = el.scrollWidth;
      const rect = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll(".lm-admin-trend__day")).filter(day => {
        const r = day.getBoundingClientRect();
        return r.right > rect.left && r.left < rect.right;
      }).map(day => {
        const r = day.getBoundingClientRect();
        return r.left >= rect.left - 1 && r.right <= rect.right + 1;
      });
    });
    expect(visible).toEqual(Array(width < 680 ? 7 : 14).fill(true));
  }
  await back.click();
  await users.click();
  await expect(page.locator(".lm-admin-users__identity").first()).toBeVisible();
  const manager = page.locator(".lm-admin-users__manage").first();
  await expect(manager.getByRole("switch").first()).toBeHidden();
  await manager.locator("summary").click();
  await expect(manager.getByRole("switch").first()).toBeVisible();
  await fit(page, ".lm-admin-scroll, .lm-admin-users__identity, .lm-admin-users__controls, .lm-admin-users__actions");
  await manager.getByRole("button", { name: "调整额度" }).click();
  const limit = page.getByLabel("每日提问上限");
  const save = page.getByRole("button", { name: "保存额度" });
  for (const invalid of ["", "-1", "0.5"]) {
    await limit.fill(invalid);
    await expect(save).toBeDisabled();
  }
  await limit.fill("0");
  await expect(save).toBeEnabled();
});

test("改件发布表单在手机和桌面不溢出，未添加图片时提示发布条件", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  await inspect(page, "/publish/mod-part");
  const form = page.getByRole("form", { name: "改件作品表单" });
  await expect(form.getByText("图文作品至少 1 张图")).toBeVisible();
  await expect(form.getByLabel("商品链接（选填）")).toBeVisible();
  await fit(page, ".lm-mod-publish, .lm-publish__field, .lm-publish__photos");
});

test("发布标题回车进入正文，话题不遗漏，键盘收起恢复小乐位置", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await loginAs(page, state.accounts.bob);
  await page.evaluate(() => localStorage.setItem("lemo.mascot.pos", JSON.stringify({ x: 0, y: 250, edge: "left" })));
  await inspect(page, "/publish");
  const form = page.locator(".lm-publish");
  const status = form.locator(".lm-publish__bar [role=status]");
  await expect(status).toBeHidden();
  const policy = form.getByRole("link", { name: "隐私政策" });
  await expect(policy).toHaveCount(1);
  expect(await policy.evaluate(node => node.getClientRects().length)).toBe(1);
  const pet = page.locator(".lm-mascot");
  await expect(pet).toBeVisible();
  const position = await pet.boundingBox();
  const title = form.getByLabel("标题（必填）");
  const content = form.getByLabel("正文", { exact: true });
  const topic = form.getByLabel("话题", { exact: true });
  const submit = form.getByRole("button", { name: "发布笔记" });
  const writes: string[] = [];
  page.on("request", req => {
    if (req.method() === "POST" && req.url().endsWith("/posts/records")) writes.push(req.url());
  });
  await title.fill("未公开的输入测试");
  await title.press("Enter");
  await expect(content).toBeFocused();
  await expect(pet).toBeHidden();
  await content.fill("先试装再喷涂");
  await content.blur();
  await expect(status).not.toContainText("图片");
  await expect(pet).toBeVisible();
  expect(await pet.boundingBox()).toEqual(position);
  await topic.fill("试装");
  await submit.click();
  await expect(topic).toBeFocused();
  await expect(page.getByText("请添加或清空话题")).toBeVisible();
  await topic.press("Enter");
  await expect(content).toHaveValue("先试装再喷涂\n#试装");
  await form.getByRole("button", { name: "预览", exact: true }).click();
  await page.getByRole("dialog", { name: "笔记预览" }).getByRole("button", { name: "继续编辑" }).click();
  await expect(content).toHaveValue("先试装再喷涂\n#试装");
  expect(writes).toEqual([]);
  await fit(page, ".lm-publish__editor, .lm-publish__actions, .lm-publish-media");
  await expect(submit).toBeInViewport({ ratio: 1 });

  // 同一组封面中切换时只改选中项，不能因入口显示长名称把正文推走。
  await page.setViewportSize({ width: 360, height: 690 });
  const toggle = form.locator(".lm-mpp-presets-toggle");
  await toggle.click();
  const titleOffset = () => title.evaluate(node => node.getBoundingClientRect().top + scrollY);
  const initial = await titleOffset();
  for (const name of ["冰川机甲", "轨道探测器", "月面巡游车"]) {
    await form.getByRole("button", { name, exact: true }).click();
    await expect(toggle).toContainText(name);
    expect(Math.abs(await titleOffset() - initial)).toBeLessThanOrEqual(1);
  }
});
