import { test, expect } from "../support/fixtures";
import { loginAs, logout, state, settleFrames } from "../support/helpers";

test.skip(process.env.E2E_EDITIONS !== "1", "通过 E2E_EDITIONS=1 在双版隔离环境执行");

test("国内消息只留通知，首次授权前不接触境外源，切换和撤回生效", async ({ page, network }) => {
  test.setTimeout(120000);
  const origin = process.env.E2E_COMMUNITY_URL!;
  // 抽屉提交后异步返回到原历史项。等 popstate 生效再跳转，避免上一层返回取消下一次导航。
  const layerClosed = () => page.waitForFunction(() => !history.state?.lemoLayer);
  const broken: string[] = [];
  page.on("response", r => { if (r.url().includes("/_next/static/") && r.status() >= 400) broken.push(r.url()); });
  await loginAs(page, state.accounts.tagReviewer);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  await page.goto("/messages");
  await expect(page.getByRole("tab", { name: "私信" })).toHaveCount(0);
  await page.goto("/posts/" + state.posts.search.legacyId);
  await page.waitForFunction(() => "next" in window);
  // 首屏加载时可能同时保留隐藏的预渲染副本。确认与原版讨论回归相同的稳定状态。
  const discussion = page.getByRole("region", { name: "评论", exact: true });
  await expect(discussion).toHaveCount(1);
  await expect(discussion.getByText("正在加载评论…")).toHaveCount(0);
  await expect(page.locator("#lm-comments")).toHaveCount(1);
  await expect(discussion.getByText("国内版评论只供浏览", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "回复", exact: true })).toHaveCount(0);
  await expect(page.locator(".lm-cmt__replybtn, .lm-cmt__prompt")).toHaveCount(0);
  await expect(page.getByLabel("评论输入框")).toHaveCount(0);
  await page.goto("/me/settings");
  const entry = page.getByRole("link", {name:"切换到国际版"});
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({width, height:width === 360 ? 600 : 820});
    await expect(entry).toBeVisible();
    await entry.scrollIntoViewIfNeeded();
    const event = (type: string, clientX = 0) => entry.dispatchEvent(type, { pointerType:"touch", isPrimary:true, pointerId:1, clientX });
    await event("pointerdown");
    await expect(entry).toHaveCSS("scale","0.98");
    await settleFrames(page, 8);
    await expect(page).toHaveURL(/me\/settings$/);
    await event("pointermove", 40);
    await event("pointercancel");
    await expect(entry).not.toHaveAttribute("data-lm-pressed", "");
    await page.emulateMedia({reducedMotion:"reduce"});
    await event("pointerdown");
    await expect(entry).toHaveCSS("scale","1");
    await event("pointerup");
    await page.emulateMedia({reducedMotion:"no-preference"});
  }
  await entry.click();
  const accept = page.getByRole("button", {name:/单独同意/});
  await expect(accept).toBeVisible();
  await page.getByRole("link",{name:/暂不同意/}).click();
  await page.getByRole("link",{name:/国际版/}).first().click();
  await expect(accept).toBeVisible();
  expect(network.requests.filter(url => url.startsWith(origin))).toEqual([]);
  expect(network.requests.some(url => /private_messages|lemo\/inbox/.test(url))).toBe(false);
  await accept.click();
  const forum = page.getByRole("tabpanel", { name: "论坛" });
  const mailbox = page.getByRole("tabpanel", { name: "私信" });
  const post = forum.getByRole("button",{name:"发帖", exact:true});
  await expect(post).toBeEnabled();
  await post.click();
  await page.getByLabel("帖子标题").fill("新作交流");
  await page.getByLabel("帖子正文").fill("分享制作经验");
  await page.getByRole("button",{name:"提交审核"}).click();
  await layerClosed();
  await expect(forum.getByText("待审核",{exact:true})).toBeVisible();
  await page.getByRole("tab",{name:"审核"}).click();
  await page.getByRole("button",{name:"通过审核"}).click();
  await page.locator(".lm-confirm-actions").getByRole("button",{name:"通过审核"}).click();
  await layerClosed();
  await expect(page.getByRole("button",{name:"通过审核"})).toHaveCount(0);
  await page.getByRole("link",{name:"切回国内版"}).click();
  await page.getByRole("link",{name:/国际版/}).first().click();
  await expect(forum.getByText("新作交流",{exact:true})).toBeVisible();
  await expect(accept).toHaveCount(0);
  for (const width of [360,390,960,1280]) {
    await page.setViewportSize({width,height:width === 360 ? 600 : 820});
    await settleFrames(page);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole("button",{name:"写评论"}).click();
  await page.getByLabel("评论内容").fill("底漆用的哪种？");
  await page.getByRole("button",{name:"提交审核"}).click();
  await layerClosed();
  await expect(forum.getByText("底漆用的哪种？",{exact:true})).toBeVisible();

  // 用同一个浏览器依次切换两个真实测试账号。新账号必须独立授权，且不能读取前一账号的待审评论。
  await page.getByRole("link",{name:"切回国内版"}).click();
  await expect(page).toHaveURL(/\/me$/);
  await logout(page);
  await loginAs(page, state.accounts.alice);
  await page.goto("/community");
  await expect(accept).toBeVisible();
  await accept.click();
  await expect(forum.getByText("新作交流",{exact:true})).toBeVisible();
  await expect(page.getByText("底漆用的哪种？",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("tab",{name:"审核"})).toHaveCount(0);
  await forum.getByRole("button",{name:"私信", exact:true}).click();
  await page.getByLabel("私信内容").fill("方便分享一下材料清单吗？");
  await page.getByRole("button",{name:"发送私信"}).click();
  await layerClosed();
  await page.getByRole("tab",{name:"私信", exact:true}).click();
  await expect(mailbox.getByText("方便分享一下材料清单吗？",{exact:true})).toBeVisible();

  await page.getByRole("link",{name:"切回国内版"}).click();
  await expect(page).toHaveURL(/\/me$/);
  await logout(page);
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/community");
  await page.getByRole("tab",{name:"私信", exact:true}).click();
  await expect(mailbox.getByText("方便分享一下材料清单吗？",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"管理授权"}).click();
  await page.getByRole("button",{name:"撤回国际社区授权"}).click();
  await page.locator(".lm-confirm-actions").getByRole("button",{name:"撤回国际社区授权"}).click();
  await expect(page.getByText(/授权已撤回/)).toBeVisible();
  await layerClosed();
  await page.goto("/community");
  await expect(accept).toBeVisible();
  expect(broken).toEqual([]);
});
