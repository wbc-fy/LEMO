import { test, expect } from "../support/fixtures";
import { loginAs, logout, state, settleFrames } from "../support/helpers";

test.skip(process.env.E2E_EDITIONS !== "1", "通过 E2E_EDITIONS=1 在双版隔离环境执行");

test("国内消息只留通知，首次授权前不接触境外源，切换和撤回生效", async ({ page, network }) => {
  test.setTimeout(120000);
  const origin = process.env.E2E_COMMUNITY_URL!;
  const domestic = process.env.E2E_BASE_URL!;
  const handoffs: boolean[] = [];
  const leaked: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== origin) return;
    const path = url.pathname;
    if (request.headers().authorization) leaked.push(path);
    if (url.searchParams.has("code") || url.searchParams.has("token") || url.hash.includes("code=")) leaked.push(path);
    if (path === "/sso") {
      handoffs.push(request.method() === "POST" && request.isNavigationRequest() &&
        /^code=[A-Za-z0-9]{48}$/.test(request.postData() ?? ""));
    }
  });
  // 抽屉提交后异步返回到原历史项。等 popstate 生效再跳转，避免上一层返回取消下一次导航。
  const layerClosed = () => page.waitForFunction(() => !history.state?.lemoLayer);
  const broken: string[] = [];
  page.on("response", response => {
    if (response.url().startsWith(origin + "/assets/") && !response.ok()) broken.push(response.url());
  });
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
  const goForum = async () => {
    await page.getByRole("tab", {name:"论坛", exact:true}).click();
  };
  const forum = page.getByRole("tabpanel", { name: "帖子", exact: true });
  const mailbox = page.getByRole("tabpanel", { name: "私信" });
  const post = forum.getByRole("button",{name:"发帖", exact:true});
  await expect(page).toHaveURL(origin + "/");
  for (const channel of ["发现","关注","资讯","官方","论坛"])
    await expect(page.getByRole("tab", {name:channel,exact:true})).toBeVisible();
  for (const width of [390,1280]) {
    await page.setViewportSize({ width, height: 840 });
    await settleFrames(page, 5);
    await page.screenshot({ path: test.info().outputPath("full-" + width + ".png"), animations: "disabled" });
  }
  expect(handoffs).toEqual([true]);
  expect(await page.evaluate(() => "next" in window && !localStorage.getItem("lemo.pb.auth"))).toBe(true);
  const cookie = (await page.context().cookies(origin)).find(item => item.name === "__Host-lemo_community");
  expect(cookie?.httpOnly && cookie.secure && cookie.sameSite === "Lax" && cookie.path === "/").toBe(true);
  expect(await page.evaluate(() => document.cookie.includes("lemo_community"))).toBe(false);
  expect((await page.context().cookies(domestic)).some(item => item.name === "__Host-lemo_community")).toBe(false);
  // 同一份资料库、原有展柜与原有作品都在 .net 的完整网站里打开。
  await page.goto(origin + "/kits");
  await expect(page.locator(".lm-library-open").first()).toBeVisible();
  // 从国际页发出带请求头的跨域请求，验证国内 Next 的预检及原站数据路径。
  expect(await page.evaluate(async base => {
    const result = await fetch(base + "/api/kit-titles", { headers: { "Content-Type": "application/json" } });
    return result.ok;
  }, domestic)).toBe(true);
  await page.goto(origin + "/cabinet");
  await expect(page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first()).toBeVisible();
  await expect(page).toHaveURL(origin + "/cabinet");
  await page.goto(origin + "/");
  await page.reload();
  await goForum();
  await expect(post).toBeEnabled();
  expect(handoffs).toEqual([true]);
  await post.click();
  await page.getByLabel("帖子标题").fill("新作交流");
  await page.getByLabel("帖子标题").press("Tab");
  await expect(page.getByLabel("帖子标题")).toHaveValue("新作交流");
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
  await goForum();
  await expect(forum.getByText("新作交流",{exact:true})).toBeVisible();
  await expect(accept).toHaveCount(0);
  for (const width of [360,390,960,1280]) {
    await page.setViewportSize({width,height:width === 360 ? 600 : 820});
    await settleFrames(page);
    const back = page.getByRole("link", {name:"切回国内版"});
    await expect(back).toBeVisible();
    await back.dispatchEvent("pointerdown", { pointerType:"touch", isPrimary:true, pointerId:3 });
    await expect(back).toHaveCSS("scale", "0.98");
    await back.dispatchEvent("pointercancel", { pointerType:"touch", isPrimary:true, pointerId:3 });
    await expect(back).not.toHaveAttribute("data-lm-pressed", "");
    await page.emulateMedia({reducedMotion:"reduce"});
    await back.dispatchEvent("pointerdown", { pointerType:"touch", isPrimary:true, pointerId:4 });
    await expect(back).toHaveCSS("scale","1");
    await back.dispatchEvent("pointerup", { pointerType:"touch", isPrimary:true, pointerId:4 });
    await page.emulateMedia({reducedMotion:"no-preference"});
    await expect(page).toHaveURL(origin + "/");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390 || width === 1280) {
      await page.screenshot({ path: test.info().outputPath("community-" + width + ".png"), animations: "disabled" });
    }
  }
  await page.getByRole("button",{name:"写评论"}).click();
  await page.getByLabel("评论内容").fill("底漆用的哪种？");
  await page.getByRole("button",{name:"提交审核"}).click();
  await layerClosed();
  await expect(forum.getByText("底漆用的哪种？",{exact:true})).toBeVisible();

  // 用同一个浏览器依次切换两个真实测试账号。新账号必须独立授权，且不能读取前一账号的待审评论。
  await page.getByRole("link",{name:"切回国内版"}).click();
  await expect(page).toHaveURL(/\/me$/);
  // 国内退出时模拟一次网络中断，重试完成后旧社区 Cookie 必须失效。
  const accountEndpoint = process.env.E2E_PB_URL + "/api/lemo/international/account";
  let exits = 0;
  await page.route(accountEndpoint, route => {
    if (route.request().postDataJSON()?.action === "logout" && ++exits === 1) return route.abort("failed");
    return route.fallback();
  });
  await logout(page);
  await expect.poll(() => exits).toBe(2);
  await expect(page.getByText("已退出登录", { exact: true }).first()).toBeVisible();
  await page.unroute(accountEndpoint);
  await page.goto(origin + "/");
  await expect(page.getByRole("link", { name: "使用乐模账号进入" })).toBeVisible();
  await expect(page.getByText("新作交流", { exact: true })).toHaveCount(0);
  await loginAs(page, state.accounts.alice);
  await page.goto("/community");
  await expect(accept).toBeVisible();
  await accept.click();
  await goForum();
  await expect(forum.getByText("新作交流",{exact:true})).toBeVisible();
  await expect(page.getByText("底漆用的哪种？",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("tab",{name:"审核"})).toHaveCount(0);
  await page.goto(origin + "/posts/" + state.posts.search.legacyId);
  await expect(discussion.getByText("国内版评论只供浏览")).toHaveCount(0);
  await page.locator("#lm-comments .lm-cmt__prompttext").click();
  await page.getByLabel("评论输入框").fill("国际站在原作品下的新评论");
  const write = page.waitForResponse(r => r.url() === origin + "/v1/reply" && r.request().method() === "POST");
  await page.locator(".lm-qreply").getByRole("button",{name:"发送",exact:true}).click();
  expect((await write).status()).toBe(200);
  await page.reload();
  await expect(page.locator("#lm-comments").getByText("国际站在原作品下的新评论", {exact:true})).toBeVisible();
  await page.goto(origin + "/messages/" + state.accounts.tagReviewer.id);
  const chat = page.getByRole("region", { name: "私信会话" });
  await chat.locator("textarea").fill("方便分享一下材料清单吗？");
  await chat.getByRole("button",{name:"发送", exact:true}).click();
  await expect(page.locator(".lm-msg-bubble").getByText("方便分享一下材料清单吗？",{exact:true}).or(
    page.locator(".lm-msg-bubble").filter({hasText:"方便分享一下材料清单吗？"})).first()).toBeVisible();
  await page.goto(origin + "/messages");
  await page.getByRole("tab",{name:"私信", exact:true}).click();
  await expect(page.getByText("方便分享一下材料清单吗？",{exact:true}).first()).toBeVisible();
  await page.goto(origin + "/");

  await page.getByRole("link",{name:"切回国内版"}).click();
  await expect(page).toHaveURL(/\/me$/);
  await logout(page);
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/community");
  await goForum();
  await page.getByRole("tab",{name:"私信", exact:true}).click();
  await expect(mailbox.getByText("方便分享一下材料清单吗？",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"管理授权"}).click();
  await page.getByRole("button",{name:"撤回国际社区授权"}).click();
  await page.locator(".lm-confirm-actions").getByRole("button",{name:"撤回国际社区授权"}).click();
  await expect(page.getByText(/授权已撤回/)).toBeVisible();
  await layerClosed();
  await page.goto(origin + "/");
  const enter = page.getByRole("link", { name: "使用乐模账号进入" });
  await expect(enter).toHaveAttribute("href", domestic + "/community");
  await expect(page.getByText("方便分享一下材料清单吗？", {exact:true})).toHaveCount(0);
  await enter.click();
  await expect(accept).toBeVisible();
  expect(handoffs).toEqual([true, true, true, true]);
  expect(leaked).toEqual([]);
  expect(broken).toEqual([]);

  // 持续断网时先退出国内账号，不能把国际站也说成已退出。
  await page.route(accountEndpoint, route => route.request().postDataJSON()?.action === "logout"
    ? route.abort("failed") : route.fallback());
  await logout(page);
  await expect(page.getByText(/国际版退出未确认/).first()).toBeVisible();
  await page.unroute(accountEndpoint);
});
