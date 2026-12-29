import { test, expect } from "../support/fixtures";
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { loginAs, logout, state, settleFrames } from "../support/helpers";

test.skip(process.env.E2E_EDITIONS !== "1", "通过 E2E_EDITIONS=1 在双版隔离环境执行");

test("国际版隔离业务接口，旧图片仍回原站，签发接口允许国际站浏览器预检", async ({ page }) => {
  const origin = process.env.E2E_COMMUNITY_URL!;
  const domestic = process.env.E2E_BASE_URL!;
  await page.goto(origin + "/me/settings");
  const photo = "/api/cabinet/photos?id=0123456789abcdefghijklmnopqr&edge=480";
  for (const path of [photo, "/api/post-cover/a/b.jpg", "/api/kit-covers/example.jpg"]) {
    const response = await page.request.get(origin + path, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe(domestic + path);
  }
  expect((await page.request.post(origin + photo, { maxRedirects: 0 })).status()).toBe(404);
  expect((await page.request.get(origin + "/api/mod-parts/play-url")).status()).toBe(404);
  // 只传无效测试值。浏览器要能读取国内接口的拒绝响应，不能因 CORS 被拦或跳转。
  const codes = await page.evaluate(async base => {
    const headers = { Authorization: "Bearer invalid", "Content-Type": "application/json" };
    const read = (path: string, method = "GET") =>
      fetch(base + path, { method, headers, redirect: "error", credentials: "omit" }).then(r => r.status);
    return Promise.all([
      read("/api/cabinet/photos?id=invalid&edge=480&preview=1"),
      read("/api/mod-parts/play-url"),
      read("/api/mod-parts/upload-ticket", "POST"),
    ]);
  }, domestic);
  expect(codes).toEqual([400, 400, 401]);
});

test("国内消息和评论入口由小乐提示，仅从设置切换，授权和撤回生效", async ({ page, network }) => {
  test.setTimeout(120000);
  const origin = process.env.E2E_COMMUNITY_URL!;
  const domestic = process.env.E2E_BASE_URL!;
  const handoffs: boolean[] = [];
  const issued: string[] = [];
  const writes: string[] = [];
  const likeRequests: boolean[] = [];
  const accountEndpoint = process.env.E2E_PB_URL + "/api/lemo/international/account";
  const leaked: string[] = [];
  page.on("request", request => {
    if (request.url() === accountEndpoint && request.method() === "POST") {
      const action = request.postDataJSON()?.action;
      if (action === "accept" || action === "issue") issued.push(action);
    }
    const url = new URL(request.url());
    if (request.url() === origin + "/v1/publication-like" && request.method() === "POST")
      likeRequests.push(request.postDataJSON().toggle);
    if (["POST","PATCH","DELETE"].includes(request.method()) && url.pathname.includes("/collections/user_interactions/records"))
      writes.push(url.pathname);
    if (url.origin !== origin && (url.origin === domestic || url.origin === process.env.E2E_PB_URL)) {
      const payload = url.href + (request.postData() ?? "");
      if (/pub_[a-f0-9]{32}|仅国际站接收本稿|国际笔记楼层|国际笔记作者回复|国际举报线索/.test(payload)) leaked.push(url.pathname);
    }
    if (["POST","PATCH","DELETE"].includes(request.method()) && url.pathname.includes("/collections/posts/records"))
      writes.push(url.pathname);
    if (request.method() === "POST" && /\/collections\/(comments|private_messages|reports)\/records$/.test(url.pathname))
      writes.push(url.pathname);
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
  await page.waitForFunction(() => "next" in window);
  const hintText = "此功能目前还不被支持";
  const notice = page.locator(".lm-mascot__bubbletext").filter({ hasText: hintText });
  const privateTab = page.getByRole("tab", { name: "私信", exact: true });
  const noEditionBadge = async () => {
    await expect(page.getByText(/国内版|国际版/)).toHaveCount(0);
  };
  await privateTab.click();
  await expect(notice).toBeVisible();
  await expect(page.getByRole("tab", { name: "通知" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(domestic + "/messages");
  await noEditionBadge();
  await page.goto("/messages/" + state.accounts.alice.id);
  await expect(notice).toBeVisible();
  await expect(page).toHaveURL(domestic + "/messages");
  await page.goto("/u/" + state.accounts.alice.handle);
  await page.getByRole("button", { name: "私信", exact: true }).first().click();
  await expect(notice).toBeVisible();
  await expect(page).toHaveURL(domestic + "/u/" + state.accounts.alice.handle);
  await page.setViewportSize({width:390,height:840});
  await page.goto("/posts/" + state.posts.search.legacyId);
  await page.waitForFunction(() => "next" in window);
  // 首屏加载时可能同时保留隐藏的预渲染副本。确认与原版讨论回归相同的稳定状态。
  const discussion = page.getByRole("region", { name: "评论", exact: true });
  await expect(discussion).toHaveCount(1);
  await expect(discussion.getByText("正在加载评论…")).toHaveCount(0);
  await expect(page.locator("#lm-comments")).toHaveCount(1);
  await noEditionBadge();
  await discussion.locator(".lm-cmt__prompttext").click();
  await expect(notice).toBeVisible();
  await expect(page.getByLabel("评论输入框")).toHaveCount(0);
  const mascot = page.locator(".lm-mascot--notice .lm-mascot__img img");
  await expect(mascot).toBeInViewport();
  await mascot.evaluate((img: HTMLImageElement) => img.decode());
  await settleFrames(page, 4);
  await page.screenshot({ path: test.info().outputPath("mascot-390.png"), animations: "disabled" });
  await expect(notice).toHaveCount(0);
  await page.locator(".lm-qreply__collapsed").first().click();
  await expect(notice).toBeVisible();
  await expect(page.getByLabel("评论输入框")).toHaveCount(0);
  await expect(page).toHaveURL(domestic + "/posts/" + state.posts.search.legacyId);
  await page.goto("/me");
  await noEditionBadge();
  await expect(page.locator('a[href="/community"]')).toHaveCount(0);
  await page.goto("/me/settings");
  const entry = page.getByRole("link", {name:"国际版", exact:true});
  const pet = page.getByRole("switch", {name:"小乐悬浮入口"});
  await pet.click();
  await expect(pet).toHaveAttribute("aria-checked","false");
  await page.goto("/messages");
  await page.waitForFunction(() => "next" in window);
  await privateTab.click();
  await expect(page.getByText(hintText, {exact:true}).first()).toBeVisible();
  await expect(notice).toHaveCount(0);
  await page.goto("/me/settings");
  await expect(pet).toHaveAttribute("aria-checked","false");
  await pet.click();
  await expect(pet).toHaveAttribute("aria-checked","true");
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({width, height:width === 360 ? 600 : 820});
    await expect(entry).toBeVisible();
    await entry.scrollIntoViewIfNeeded();
    if (width === 390) await page.screenshot({ path: test.info().outputPath("settings-390.png"), animations: "disabled" });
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
  const risk = page.getByRole("button", {name:"我已了解风险，继续", exact:true});
  const cancel = page.getByRole("link", {name:"取消，留在本站", exact:true});
  const checkRisk = async (tickets: number) => {
    await expect(page.getByRole("heading",{name:"即将离开本站"})).toBeVisible();
    await expect(page.getByText(/lemo67.net。访问该网站存在风险/).first()).toBeVisible();
    await expect(page.getByText(/私下交易与本站无关/)).toBeVisible();
    await expect(accept).toHaveCount(0);
    expect(issued).toHaveLength(tickets);
    expect(handoffs).toHaveLength(tickets);
  };
  await checkRisk(0);
  for (const width of [390,1280]) {
    await page.setViewportSize({width,height:840});
    await settleFrames(page, 4);
    await expect(risk).toBeInViewport();
    await expect(cancel).toBeInViewport();
    const touch = (type: string, clientX = 0) => risk.dispatchEvent(type, { pointerType:"touch", isPrimary:true, pointerId:5, clientX });
    await touch("pointerdown");
    await expect(risk).toHaveCSS("scale","0.98");
    await settleFrames(page, 8);
    await touch("pointermove", 40);
    await touch("pointercancel");
    await expect(risk).not.toHaveAttribute("data-lm-pressed", "");
    await page.emulateMedia({reducedMotion:"reduce"});
    await touch("pointerdown");
    await expect(risk).toHaveCSS("scale", "1");
    await touch("pointerup");
    await page.emulateMedia({reducedMotion:"no-preference"});
    await checkRisk(0);
    await page.screenshot({path:test.info().outputPath("risk-"+width+".png"),animations:"disabled"});
  }
  await cancel.click();
  await expect(page).toHaveURL(domestic + "/me/settings");
  await entry.click();
  await checkRisk(0);
  await risk.click();
  await expect(accept).toBeVisible();
  await page.getByRole("link",{name:/暂不同意/}).click();
  await entry.click();
  await checkRisk(0);
  await risk.click();
  await expect(accept).toBeVisible();
  expect(network.requests.filter(url => url.startsWith(origin))).toEqual([]);
  expect(network.requests.some(url => /private_messages|lemo\/inbox/.test(url))).toBe(false);
  expect(writes).toEqual([]);
  await accept.click();
  const goForum = async () => {
    await expect(page).toHaveURL(origin + "/");
    await page.goto(origin + "/me/settings");
    await page.getByRole("link", {name:"论坛", exact:true}).click();
    await expect(page).toHaveURL(origin + "/community");
  };
  const back = page.getByRole("link", {name:"返回原站", exact:true});
  const goBack = async () => {
    await page.goto(origin + "/me/settings");
    await expect(back).toHaveAttribute("href", domestic + "/me/settings");
    await back.click();
    await expect(page).toHaveURL(domestic + "/me/settings");
  };
  const forum = page.getByRole("tabpanel", { name: "帖子", exact: true });
  const mailbox = page.getByRole("tabpanel", { name: "私信" });
  const post = forum.getByRole("button",{name:"发帖", exact:true});
  await expect(page).toHaveURL(origin + "/");
  for (const channel of ["发现","关注","资讯","官方"])
    await expect(page.getByRole("tab", {name:channel,exact:true})).toBeVisible();
  await noEditionBadge();
  await expect(page.getByRole("tab",{name:"论坛",exact:true})).toHaveCount(0);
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
  // 与国内共用展柜，图文则走同源私有待审区，不能写到国内 posts 集合。
  await page.goto(origin + "/publish");
  const article = page.locator("form").filter({ has: page.getByLabel("标题（必填）") });
  const title = "独立图文 " + state.runId;
  // 表单出现即输入。先核对首笔和表单计数，再填正文，不能靠重填掩盖首笔丢失。
  const fillNote = async (heading: string, body: string) => {
    const field = article.getByLabel("标题（必填）");
    const content = article.getByLabel("正文");
    await field.fill(heading);
    await expect(field).toHaveValue(heading);
    await expect(article.getByText(heading.length + "/40",{ exact:true })).toBeVisible();
    await content.fill(body);
    await expect(field).toHaveValue(heading);
    await expect(content).toHaveValue(body);
  };
  await fillNote(title, "仅国际站接收本稿");
  const images = await Promise.all(["red", "blue"].map(async background => ({
    name: background + ".png", mimeType: "image/png",
    buffer: await sharp({ create: { width: 320, height: 240, channels: 3, background } }).png().toBuffer(),
  })));
  await article.locator(".lm-mpp-file-input").first().setInputFiles(images);
  await expect(article.getByText(/点图设封面/)).toHaveCount(1);
  await article.getByRole("button", { name: /^创作来源/ }).click();
  await page.getByRole("menuitemradio", { name: "本人原创" }).click();
  await article.getByRole("checkbox", { name: /我有权发布/ }).check();
  await expect(article.getByLabel("标题（必填）")).toHaveValue(title);
  await expect(article.getByLabel("正文")).toHaveValue("仅国际站接收本稿");
  const receipt = page.waitForResponse(async r => r.url() === origin + "/v1/publications" &&
    (!r.ok() || (await r.json()).status === "pending"));
  await article.getByRole("button", { name: "发布笔记" }).click();
  const submitted = await receipt;
  expect(submitted.status()).toBe(200);
  const receiptData = await submitted.json();
  expect(receiptData).toMatchObject({ status: "pending", images: 2, coverIndex: 0 });
  const submittedId = receiptData.id;
  await expect(page).toHaveURL(origin + "/");
  await page.goto(origin + "/me/posts");
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const note = page.getByRole("listitem").filter({ hasText: title });
  await expect(note.locator('a[href*="edit="]')).toHaveCount(0);
  await note.getByRole("button", { name: "预览", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "待审笔记预览" });
  await expect(preview.getByText("仅国际站接收本稿")).toBeVisible();
  await expect(preview.getByAltText("待审图片 1")).toHaveJSProperty("naturalWidth", 320);
  await preview.getByRole("button", { name: "下一张" }).click();
  await expect(preview.getByAltText("待审图片 2")).toHaveJSProperty("naturalWidth", 320);
  await page.keyboard.press("Escape");
  await page.goto(origin + "/me/drafts");
  await expect(note.getByRole("button", { name: "预览", exact: true })).toBeVisible();
  await expect(note.getByText(/继续编辑|重新选择/)).toHaveCount(0);
  const drafts = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("lemo.post.draft.")));
  await page.goto(origin + "/publish");
  await fillNote("保留本机草稿", "不应被待审稿覆盖");
  await expect.poll(async () => JSON.stringify(await drafts())).toContain("保留本机草稿");
  await page.goto(origin + "/me/drafts");
  await expect(page.getByText("保留本机草稿").first()).toBeVisible();
  const saved = await drafts();
  await page.goto(origin + "/publish?edit=" + encodeURIComponent(submittedId));
  await expect(page.getByText(/待审核的笔记暂时不能编辑/)).toBeVisible();
  await expect(page.getByRole("form", { name: "笔记表单" })).toHaveCount(0);
  await page.goto(origin + "/me/posts");
  expect(await drafts()).toEqual(saved);
  expect(writes).toEqual([]);
  // 复用本人真实提交的两张图片。仅外部结论由测试夹具代替，领取、取图、展示授权、评论审批走服务模块。
  const approve = (...args: string[]) => execFileSync(process.execPath,
    [join(process.env.E2E_REPO_ROOT!, "tests/e2e/support/publication-flow.mjs"), submittedId, ...args],
    { windowsHide: true, encoding: "utf8", timeout: 10000 });
  const publicId = approve();
  expect(publicId).toMatch(/^pub_[0-9a-f]{32}$/);
  const detailUrl = origin + "/posts/" + publicId;
  const sendNoteComment = async (body: string) => {
    await page.getByLabel("评论输入框").fill(body);
    const sent = page.waitForResponse(r => r.url() === origin + "/v1/publication-reply");
    await page.locator(".lm-qreply").getByRole("button",{ name:"发送",exact:true }).click();
    const response = await sent;
    expect(response.status()).toBe(200);
    return (await response.json()).id as number;
  };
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
  await goBack();
  await entry.click();
  await checkRisk(1);
  await cancel.click();
  await expect(page).toHaveURL(domestic + "/me/settings");
  await entry.click();
  await checkRisk(1);
  await risk.click();
  await goForum();
  await expect(forum.getByText("新作交流",{exact:true})).toBeVisible();
  await expect(accept).toHaveCount(0);
  await page.goto(origin + "/me/settings");
  for (const width of [360,390,960,1280]) {
    await page.setViewportSize({width,height:width === 360 ? 600 : 820});
    await settleFrames(page);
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
    await expect(page).toHaveURL(origin + "/me/settings");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole("link",{name:"论坛",exact:true}).click();
  await page.getByRole("button",{name:"写评论"}).click();
  await page.getByLabel("评论内容").fill("底漆用的哪种？");
  await page.getByRole("button",{name:"提交审核"}).click();
  await layerClosed();
  await expect(forum.getByText("底漆用的哪种？",{exact:true})).toBeVisible();

  // 用同一个浏览器依次切换两个真实测试账号。新账号必须独立授权，且不能读取前一账号的待审评论。
  await goBack();
  // 国内退出时模拟一次网络中断，重试完成后旧社区 Cookie 必须失效。
  let exits = 0;
  await page.route(accountEndpoint, route => {
    if (route.request().postDataJSON()?.action === "logout" && ++exits === 1) return route.abort("failed");
    return route.fallback();
  });
  await logout(page);
  await expect.poll(() => exits).toBe(2);
  await expect(page.getByText("已退出登录", { exact: true }).first()).toBeVisible();
  await page.unroute(accountEndpoint);
  await page.goto(origin + "/community");
  await expect(page.getByRole("link", { name: "使用乐模账号进入" })).toBeVisible();
  await expect(page.getByText("新作交流", { exact: true })).toHaveCount(0);
  await loginAs(page, state.accounts.alice);
  await page.goto("/community");
  await checkRisk(2);
  await risk.click();
  await expect(accept).toBeVisible();
  await accept.click();
  await goForum();
  await expect(forum.getByText("新作交流",{exact:true})).toBeVisible();
  await expect(page.getByText("底漆用的哪种？",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("tab",{name:"审核"})).toHaveCount(0);
  await page.goto(origin + "/me/drafts");
  await expect(page.getByText("本机没有单独保存的笔记草稿。")).toBeVisible();
  await expect(page.getByText("账号还没有未完成的笔记。")).toBeVisible();
  await expect(page.getByText("保留本机草稿").or(page.getByText(title))).toHaveCount(0);
  await page.goto(origin + "/community");
  const notes = page.getByRole("tab",{ name:"笔记",exact:true });
  await notes.click();
  const lookup = page.getByLabel("笔记关键词");
  await lookup.fill("独立图文");
  await lookup.press("Enter");
  const card = page.getByRole("link").filter({ hasText:title });
  await expect(card).toHaveAttribute("href","/posts/" + publicId);
  await card.click();
  await expect(page).toHaveURL(detailUrl);
  await expect(page.getByRole("heading",{ name:title })).toBeVisible();
  await expect(page.getByText("仅国际站接收本稿",{ exact:true })).toBeVisible();
  const heart = page.locator(".lm-qreply__like");
  const star = page.locator(".lm-qreply .lm-favorite-toggle");
  const savedNotes = page.getByRole("region",{ name:"收藏的社区笔记" });
  async function openSavedNotes() {
    await page.goto(origin + "/me/favorites");
    await savedNotes.getByRole("button",{ name:"收藏的社区笔记" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  async function toggleFavorite(favorited: boolean, favorites: number) {
    const response = page.waitForResponse(r => r.url() === origin + "/v1/publication-favorite" &&
      r.request().method() === "POST" && r.request().postDataJSON().toggle === true);
    await star.click();
    const result = await response;
    expect(result.request().postDataJSON()).toEqual({ id:publicId,toggle:true });
    expect(result.status()).toBe(200);
    expect(await result.json()).toEqual({ favorited,favorites });
    await expect(star).toHaveAttribute("aria-pressed",String(favorited));
    await expect(star).toHaveText(String(favorites));
  }
  async function expectLike(liked: boolean, count: number) {
    await expect(heart).toHaveAttribute("aria-pressed",String(liked));
    await expect(heart).toHaveText(String(count));
    await expect(heart).toHaveAccessibleName(liked ? "取消喜欢" : "喜欢");
  }
  async function toggleLike(liked: boolean, likes: number) {
    const response = page.waitForResponse(r => r.url() === origin + "/v1/publication-like" &&
      r.request().method() === "POST" && r.request().postDataJSON().toggle === true);
    await heart.click();
    const result = await response;
    expect(result.request().postDataJSON()).toEqual({ id:publicId,toggle:true });
    expect(result.status()).toBe(200);
    expect(await result.json()).toEqual({ liked,likes });
    await expectLike(liked,likes);
  }
  for (const [index,width] of [390,1280].entries()) {
    await page.setViewportSize({ width,height:840 });
    await expectLike(false,0);
    await expect(star).toHaveAttribute("aria-pressed","false");
    await expect(star).toHaveText("0");
    if (index) await page.getByRole("button",{ name:"下一张",exact:true }).click();
    const photo = page.getByAltText("笔记图片 " + (index + 1));
    await expect(photo).toHaveJSProperty("naturalWidth",320);
    const src = await photo.getAttribute("src");
    expect(src).toMatch(/^data:image\/jpeg;base64,/);
    const { channels } = await sharp(Buffer.from(src!.split(",")[1],"base64")).stats();
    expect(channels[index * 2].mean).toBeGreaterThan(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await toggleLike(true,1);
  await toggleFavorite(true,1);
  await openSavedNotes();
  const savedNote = savedNotes.getByRole("link").filter({ hasText:title });
  await expect(savedNote).toHaveAttribute("href","/posts/" + publicId);
  await savedNote.click();
  await expect(page).toHaveURL(detailUrl);
  await page.setViewportSize({ width:390,height:840 });
  await page.reload();
  await expectLike(true,1);
  await expect(star).toHaveAccessibleName("取消收藏");
  await toggleFavorite(false,0);
  await toggleFavorite(true,1);
  await page.getByRole("button",{ name:"举报笔记",exact:true }).click();
  await page.getByRole("tab",{ name:"垃圾广告" }).click();
  await page.getByLabel("举报补充说明").fill("国际举报线索");
  const flag = page.waitForResponse(r => r.url() === origin + "/v1/publication-flag");
  await page.getByRole("button",{ name:"提交举报" }).click();
  const flagReceipt = await flag;
  expect(flagReceipt.request().postDataJSON()).toEqual({ id:publicId, body:"垃圾广告\n国际举报线索" });
  expect(flagReceipt.status()).toBe(200);
  expect(await flagReceipt.json()).toEqual({ ok:true,created:true });
  await layerClosed();
  await page.getByRole("button",{ name:"举报笔记",exact:true }).click();
  await page.getByRole("tab",{ name:"垃圾广告" }).click();
  const duplicateFlag = page.waitForResponse(r => r.url() === origin + "/v1/publication-flag");
  await page.getByRole("button",{ name:"提交举报" }).click();
  expect(await (await duplicateFlag).json()).toEqual({ ok:true,created:false });
  await expect(page.getByText("你已举报过该笔记，无需重复提交",{ exact:true })).toBeVisible();
  await layerClosed();
  await toggleLike(false,0);
  await toggleLike(true,1);
  expect(likeRequests.filter(Boolean)).toHaveLength(3);
  await page.locator("#lm-comments .lm-cmt__prompttext").click();
  const floor = await sendNoteComment("国际笔记楼层");
  await expect(page.locator("#lm-comments").getByText("国际笔记楼层",{ exact:true })).toBeVisible();
  approve(publicId,String(floor));
  expect(writes).toEqual([]);
  expect(leaked).toEqual([]);
  const beforeLegacy = likeRequests.length;
  await page.goto(origin + "/posts/" + state.posts.search.legacyId);
  await noEditionBadge();
  await expect(heart).toHaveAccessibleName(/^(取消)?喜欢$/);
  await expect(star).toHaveAccessibleName(/^(取消)?收藏$/);
  await page.locator("#lm-comments .lm-cmt__prompttext").click();
  await page.getByLabel("评论输入框").fill("国际站在原作品下的新评论");
  const write = page.waitForResponse(r => r.url() === origin + "/v1/reply" && r.request().method() === "POST");
  await page.locator(".lm-qreply").getByRole("button",{name:"发送",exact:true}).click();
  expect((await write).status()).toBe(200);
  await page.reload();
  await expect(page.locator("#lm-comments").getByText("国际站在原作品下的新评论", {exact:true})).toBeVisible();
  expect(likeRequests).toHaveLength(beforeLegacy);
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

  await goBack();
  await logout(page);
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/community");
  await checkRisk(3);
  await risk.click();
  await goForum();
  await openSavedNotes();
  await expect(savedNotes.getByText("还没有收藏的社区笔记")).toBeVisible();
  await expect(savedNote).toHaveCount(0);
  await page.goto(detailUrl + "#lm-comments");
  await expectLike(false,1);
  await expect(page.getByRole("heading",{ name:title })).toBeVisible();
  await expect(page.getByRole("button",{ name:"举报笔记" })).toHaveCount(0);
  await expect(star).toHaveAttribute("aria-pressed","false");
  await expect(star).toHaveText("1");
  await toggleFavorite(true,2);
  const root = page.locator("#lm-comments .lm-cmt__item").filter({ hasText:"国际笔记楼层" });
  await expect(root).toBeInViewport();
  const reacted = page.waitForResponse(r => r.url() === origin + "/v1/publication-reaction");
  await root.getByLabel("点赞",{ exact:true }).click();
  expect(await (await reacted).json()).toEqual({ active:true });
  await expect(root.getByLabel("取消点赞")).toBeVisible();
  await root.getByRole("button",{ name:"回复",exact:true }).first().click();
  const child = await sendNoteComment("国际笔记作者回复");
  approve(publicId,String(child));
  await page.reload();
  await expect(root.locator(".lm-cmt__reply").getByText("国际笔记作者回复",{ exact:true })).toBeVisible();
  await page.goto(origin + "/me/posts");
  await note.getByRole("button",{ name:/更多操作/ }).click();
  await page.getByRole("button",{ name:"删除笔记",exact:true }).click();
  await page.getByRole("button",{ name:"确认删除",exact:true }).click();
  await expect(note).toHaveCount(0);
  await layerClosed();
  await openSavedNotes();
  await expect(savedNotes.getByText("还没有收藏的社区笔记")).toBeVisible();
  await page.goto(detailUrl);
  await expect(page.getByText("笔记不存在或已不可见")).toBeVisible();
  await expect(heart).toHaveCount(0);
  await expect(star).toHaveCount(0);
  await expect(page.getByRole("button",{ name:"举报笔记" })).toHaveCount(0);
  await expect(page.locator("#lm-comments")).toHaveCount(0);
  await expect(page.getByAltText(/笔记图片/)).toHaveCount(0);
  // 即使持有旧编号并绕开界面，也不能继续取图或读取楼层。
  expect(await page.evaluate(async id => {
    const read = (path: string, body: object, extra = {}) => fetch("/v1/" + path, {
      method: "POST", headers: { "Content-Type":"application/json", ...extra }, body: JSON.stringify(body),
    });
    const { subject,revision } = await (await read("session",{})).json();
    const headers = { "X-Lemo-Subject":subject, "X-Lemo-Revision":revision };
    return Promise.all([
      read("publication-image",{ id,slot:0 },headers).then(r => r.status),
      read("publication-discussion",{ id,page:1,perPage:10 },headers).then(r => r.status),
      read("publication-like",{ id,toggle:false },headers).then(r => r.status),
      read("publication-like",{ id,toggle:true },headers).then(r => r.status),
      read("publication-favorite",{ id,toggle:false },headers).then(r => r.status),
      read("publication-favorite",{ id,toggle:true },headers).then(r => r.status),
      read("publication-flag",{ id,body:"国际举报线索" },headers).then(r => r.status),
    ]);
  },publicId)).toEqual([404,404,404,404,404,404,404]);
  await page.goto(origin + "/community");
  await notes.click();
  await lookup.fill("独立图文");
  await lookup.press("Enter");
  await expect(page.getByText("未找到相关笔记")).toBeVisible();
  expect(writes).toEqual([]);
  expect(leaked).toEqual([]);
  await page.getByRole("tab",{name:"私信", exact:true}).click();
  await expect(mailbox.getByText("方便分享一下材料清单吗？",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"管理授权"}).click();
  await page.getByRole("button",{name:"撤回社区授权"}).click();
  await page.locator(".lm-confirm-actions").getByRole("button",{name:"撤回社区授权"}).click();
  await expect(page.getByText(/授权已撤回/)).toBeVisible();
  await layerClosed();
  await page.goto(origin + "/community");
  const enter = page.getByRole("link", { name: "使用乐模账号进入" });
  await expect(enter).toHaveAttribute("href", domestic + "/community");
  await expect(page.getByText("方便分享一下材料清单吗？", {exact:true})).toHaveCount(0);
  await enter.click();
  await checkRisk(4);
  await risk.click();
  await expect(accept).toBeVisible();
  expect(issued).toEqual(["accept", "issue", "accept", "issue"]);
  expect(handoffs).toEqual([true, true, true, true]);
  expect(leaked).toEqual([]);
  expect(broken).toEqual([]);

  // 持续断网时先退出国内账号，不能把国际站也说成已退出。
  await page.route(accountEndpoint, route => route.request().postDataJSON()?.action === "logout"
    ? route.abort("failed") : route.fallback());
  await logout(page);
  await expect(page.getByText(/未能确认 lemo67.net 的会话已结束/).first()).toBeVisible();
  await page.unroute(accountEndpoint);
});
