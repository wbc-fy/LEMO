/**
 * A/B 账号切换（真实 UI）：
 *   1) 基础隔离：A 登录 → 退出 → B 登录，各自只看到自己的笔记；
 *   2) **跨账号旧请求竞态**（复审 P2.1）：A 的「我的笔记」请求被确定性闸门扣住，
 *      全程用站内客户端导航（不整页 reload）切到 B，等 B 的新身份与新列表建立后，
 *      再释放 A 的旧响应；旧响应必须被丢弃、不得回填 B 的列表。
 */
import { expect, test } from "../support/fixtures";
import { loginAs, logout, settleFrames, state } from "../support/helpers";
import { fetchFromPb, pbRouteMatcher } from "../support/pb-route";

async function openMe(page: import("@playwright/test").Page) {
  await page.getByRole("link", { name: "我", exact: true }).click();
  await expect(page).toHaveURL(/\/me$/);
}

async function loginThroughUi(page: import("@playwright/test").Page, handle: string, password: string) {
  const form = page.locator("form.lm-auth__form");
  await form.getByLabel("用户名 / 邮箱").fill(handle);
  await form.getByLabel("密码", { exact: true }).fill(password);
  await form.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/me$/, { timeout: 20_000 });
  await expect(page.getByText(`LEMO号：${handle}`)).toBeVisible();
}

test.describe("A/B 账号切换", () => {
  /* 移动视口：底部导航在桌面（≥960）被 CSS 隐藏，而站内切号必须走它的客户端导航
     （不能用整页 goto，否则 React 状态被销毁，竞态用例失去意义）。 */
  test.use({ viewport: { width: 390, height: 844 } });

  test("切换后列表与身份只属于当前账号", async ({ page }) => {
    await loginAs(page, state.accounts.alice);
    await page.goto("/me/posts");
    await expect(page.getByText(state.posts.alice.title)).toBeVisible();
    await expect(page.getByText(state.posts.bob.title)).toHaveCount(0);

    await logout(page);
    await loginAs(page, state.accounts.bob);
    await page.goto("/me/posts");
    await expect(page.getByText(state.posts.bob.title)).toBeVisible();
    await expect(page.getByText(state.posts.alice.title)).toHaveCount(0);
  });

  test("跨账号旧请求：新身份建立后释放旧响应不得回填", async ({ page }) => {
    await loginAs(page, state.accounts.alice);

    let releaseOld!: () => void;
    const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
    let markFetched!: () => void;
    const oldFetched = new Promise<void>((resolve) => { markFetched = resolve; });
    let markDelivered!: () => void;
    const oldDelivered = new Promise<void>((resolve) => { markDelivered = resolve; });
    let held = false;
    let bobListRequests = 0;

    // 在进入「我的笔记」前挂闸门，只扣 A 的那条列表请求
    // 只匹配本轮 PB 的确切 origin；普通放行 fallback 给共享网络守卫
    await page.route(pbRouteMatcher("/api/collections/posts/records"), async (route) => {
      const request = route.request();
      const url = request.url();
      if (request.method() !== "GET") {
        await route.fallback();
        return;
      }
      if (!held && url.includes(state.accounts.alice.id)) {
        held = true;
        const response = await fetchFromPb(route);
        const text = await response.text();
        // 证明扣住的是"真的含 A 数据"的响应；否则本用例即使绿也是空转
        expect(text).toContain(state.posts.alice.title);
        markFetched();
        await oldGate;
        await route.fulfill({ status: response.status(), contentType: "application/json", body: text });
        markDelivered();
        return;
      }
      if (url.includes(state.accounts.bob.id)) bobListRequests += 1;
      await route.fallback();
    });

    // A 的列表请求被扣住：页面只有骨架，不能出现 A 的内容（还没到）
    await page.getByRole("link", { name: "我的笔记" }).click();
    await expect(page).toHaveURL(/\/me\/posts$/);
    await oldFetched;
    await expect(page.getByText(state.posts.alice.title)).toHaveCount(0);

    // ---------- 以下全部是站内客户端导航，不做整页 goto/reload ----------
    await openMe(page);
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.getByRole("dialog").getByRole("button", {name:"确认退出"}).click();
    await expect(page).toHaveURL(/\/$/);

    await openMe(page); // 登出态「我的」→ 登录引导
    await page.getByRole("link", { name: "去登录 / 注册" }).click();
    await expect(page).toHaveURL(/\/login/);
    await loginThroughUi(page, state.accounts.bob.handle, state.accounts.bob.password);

    // 新身份建立后打开 B 的列表（B 的请求放行）
    await page.getByRole("link", { name: "我的笔记" }).click();
    await expect(page.getByText(state.posts.bob.title)).toBeVisible();
    expect(bobListRequests).toBeGreaterThan(0);

    // 记录释放旧响应之后任何一次"A 的标题出现在列表里"的渲染
    await page.evaluate((staleTitle) => {
      const w = window as unknown as { __staleAccountFlash: number };
      w.__staleAccountFlash = 0;
      const record = () => {
        const stale = [...document.querySelectorAll(".lm-my-posts__item")]
          .some((el) => el.textContent?.includes(staleTitle));
        if (stale) w.__staleAccountFlash += 1;
      };
      new MutationObserver(record).observe(document.body, { childList: true, subtree: true });
    }, state.posts.alice.title);

    releaseOld();
    await oldDelivered;
    await settleFrames(page, 4);

    expect(await page.evaluate(() => (window as unknown as { __staleAccountFlash: number }).__staleAccountFlash)).toBe(0);
    await expect(page.getByText(state.posts.alice.title)).toHaveCount(0);
    await expect(page.getByText(state.posts.bob.title)).toBeVisible();
  });
});
