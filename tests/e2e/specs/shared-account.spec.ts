import { expect, test } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";

test.skip(process.env.E2E_SHARED_ACCOUNT !== "1", "仅在两台临时 PocketBase 和两套原站页面下运行");

test("原站从设置授权进入，展柜与消息各用本端身份，撤权和切号不复用旧凭据", async ({ page, network }) => {
  test.setTimeout(120000);
  const full = process.env.E2E_COMMUNITY_URL!;
  const site = process.env.E2E_SITE_PB!;
  const tools = process.env.E2E_PB_URL!;
  const wrong: string[] = [];
  let checkingSearch = false;
  const successes = new Set<string>();
  page.on("request", req => {
    const url = new URL(req.url());
    if (checkingSearch && (url.origin === tools || url.origin === process.env.E2E_BASE_URL)) {
      const content = [url.searchParams.toString(), req.headers().referer, req.postData()].join(" ");
      if (url.pathname.startsWith("/api/search/") ||
          ["仅本站联验型号","联验厂","展柜检索仅限本站","联验公开成"].some(word => content.includes(word) || content.includes(encodeURIComponent(word))))
        wrong.push("完整站检索内容误入共享端 " + url.pathname);
    }
    if (url.origin === tools && (url.pathname.includes("/agent_memories/") ||
        url.pathname.includes("/kit_quote_reviews/") ||
        (url.pathname.includes("/owned_models/") && req.method() === "PATCH" && req.postData()?.includes("kit:sitefixture")) ||
        (/kit_prices|kit-market|kit-dealers/.test(url.pathname) && decodeURIComponent(url.search).includes("sitefixture"))))
      wrong.push("私人偏好或本站报价误入共享端");
    if (url.origin === tools && url.pathname.includes("/kits/") && decodeURIComponent(url.search).includes("kit:sitefixture"))
      wrong.push("本站编号误入共享目录");
    const token = req.headers().authorization?.replace(/^Bearer /, "");
    if (!token?.startsWith("lweb_")) return;
    const { aud } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    const allowed = aud === "lemo-full" ? [site, full] : aud === "lemo-web" ? [tools, process.env.E2E_BASE_URL] : [];
    if (!allowed.includes(url.origin) || url.search.includes(token)) wrong.push(url.pathname);
  });
  page.on("response", response => {
    if (response.status() !== 200 || response.request().method() !== "GET") return;
    const url = new URL(response.url());
    if (response.request().headers().authorization) successes.add(url.origin + url.pathname);
  });

  async function enter(user: typeof state.accounts.alice) {
    await loginAs(page, user);
    if (user === state.accounts.alice) {
      const follows: string[] = [];
      page.on("request", req => {
        if (req.method() === "POST" && req.url().startsWith(tools + "/api/collections/follows/records")) follows.push(req.url());
      });
      await page.goto("/u/" + state.accounts.bob.handle);
      const follow = page.getByRole("button", { name: "关注", exact: true });
      await follow.click();
      await expect(page.locator(".lm-mascot__bubbletext").filter({ hasText: "此功能目前还不被支持" })).toBeVisible();
      await expect(follow).toBeVisible();
      expect(follows).toEqual([]);
    }
    await page.goto("/me/settings");
    await page.getByRole("link", { name: "国际版", exact: true }).click();
    await expect(page.getByText("当前乐模号 @" + user.handle, { exact:true })).toBeVisible();
    await expect(page.getByText(/两站均由 临时社区 运营/)).toBeVisible();
    await page.getByRole("button", { name: "我已了解风险，继续" }).click();
    await expect(page.getByText(/保留在国内，不迁入国际站/)).toBeVisible();
    await expect(page.getByText(/test@example\.invalid/)).toBeVisible();
    const exchange = (base: string) => page.waitForResponse(r =>
      r.url() === base + "/api/lemo/international/web" && r.request().method() === "POST");
    const local = exchange(site);
    const original = exchange(tools);
    await page.getByRole("button", { name: /单独同意/ }).click();
    await expect(page).toHaveURL(full + "/");
    const [a, b] = await Promise.all([local, original]);
    expect(a.status()).toBe(200);
    expect(b.status()).toBe(200);
    const { record, subject, token } = await a.json();
    const shared = await b.json();
    expect(shared.subject).toBe(subject);
    expect(shared.record.id).toBe(user.id);
    if (user === state.accounts.alice) {
      // 图片和描述只交给当前完整站，使用本次签发的站点票据。
      const jpeg = await (await import("sharp")).default({
        create:{width:32,height:32,channels:3,background:"#000"},
      }).jpeg().toBuffer();
      for (const data of [{text:"仅本站联验型号"},jpeg]) {
        const response = await page.request.post(full + "/api/search/discover", {
          headers: {Origin:full,Authorization:"Bearer "+token,
            "Content-Type":Buffer.isBuffer(data) ? "image/jpeg" : "application/json"},
          data, maxRedirects:0,
        });
        expect(response.status()).toBe(200);
        const result = await response.json();
        expect(result.hits).toEqual(expect.arrayContaining([expect.objectContaining({id:"kit:sitefixture0001"})]));
      }
      // 用刚签发的工具票建立一条公开样本，不写底层库或跳过权限、审核。
      const create = async (name: string, data: Record<string,unknown>) => {
        const res = await page.request.post(tools + "/api/collections/" + name + "/records", {
          headers:{ Origin:full, Authorization:shared.token }, data, maxRedirects:0,
        });
        const result = await res.json();
        expect(res.status(), name + ": " + result.message).toBe(200);
        return result.id;
      };
      const model = await create("owned_models", {
        isPublic:true,ownerId:user.id,legacyId:"catalog_public",modelName:"联验公开成品",
        status:"display",addedAt:new Date().toISOString(),cover:{gradient:["#123456","#234567"]},
      });
      await create("owned_model_parts", { ownedModelId:model, siteRef:"kit:sitefixture0001" });
    }
    expect(record.id).not.toBe(user.id);
    expect(record.handle).toBe(user.handle);
    expect(record.name).toBe(user.name);
    await expect.poll(() => page.evaluate(() =>
      Object.keys(sessionStorage).some(k => k.startsWith("lemo.shared.v1:")))).toBe(true);
    await page.goto(full + "/me");
    await expect(page.getByText("LEMO号：" + record.handle)).toBeVisible();
    return record;
  }

  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await page.goto("/");
  await expect(tab("资讯")).toBeVisible();
  await expect(tab("论坛")).toHaveCount(0);
  await expect(tab("关注")).toHaveCount(0);
  await expect(page.locator("#lm-panel-plaza a[href='/cabinet']")).toBeVisible();
  await expect(page.locator("#lm-panel-plaza a[href='/kits']")).toBeVisible();
  for (const path of ["/agent", "/publish", "/publish/mod-part"]) {
    await page.goto(path);
    await expect(page.locator("p[role=status]").filter({ hasText:"此功能目前还不被支持" })).toBeVisible();
    await expect(page.getByLabel("标题（必填）")).toHaveCount(0);
  }
  expect((await page.request.post(process.env.E2E_BASE_URL + "/api/agent/chat")).status()).toBe(503);
  expect((await page.request.get(process.env.E2E_BASE_URL + "/api/agent/history")).status()).toBe(403);
  await page.goto("/search");
  await expect(page.getByRole("tab", { name:"模型", exact:true })).toBeVisible();
  await expect(page.getByRole("tab", { name:/^(笔记|用户)$/ })).toHaveCount(0);
  await page.goto("/tags?type=brand&tab=posts&value=" + encodeURIComponent("联验厂"));
  const categories = page.getByRole("navigation", { name:"标签内容" });
  await expect(categories.getByRole("link", {name:"藏品"})).toHaveAttribute("aria-current","page");
  await expect(categories.getByRole("link", {name:"帖子"})).toHaveCount(0);
  await page.goto("/kits/gallerykit00001");
  const prompt = page.getByRole("button",{name:"参与评论"});
  await expect(prompt).toBeVisible();
  await prompt.click();
  await expect(page.getByText("此功能目前还不被支持",{exact:true}).first()).toBeVisible();
  await expect(page.locator('a[href="#lm-comments"]')).toHaveCount(0);
  const first = await enter(state.accounts.alice);
  // 仅模拟对话可用状态。真实访问本地临时 PB 偏好表，禁止发起模型请求。
  await page.route(full+"/api/agent/state*", route => route.fulfill({json:{ok:true,enabled:true,exp:0,chatCount:0,mood:"idle"}}));
  await page.route(full+"/api/agent/chat*", route => { wrong.push("不应发起对话"); return route.abort(); });
  const memory = async () => {
    await page.goto(full+"/agent");
    await page.getByRole("button",{name:"偏好",exact:true}).click();
    const panel = page.getByRole("dialog",{name:"长期偏好"});
    await expect(panel.locator("textarea")).toBeEnabled();
    return panel;
  };
  const preference = await memory();
  await preference.locator("textarea").fill("喜欢素组");
  await preference.getByRole("button",{name:"保存偏好"}).click();
  await expect(preference).toBeHidden();
  await expect((await memory()).locator("textarea")).toHaveValue("喜欢素组");
  await page.keyboard.press("Escape");
  // 两个展柜分区均走真实隔离库，只拦截本站对话请求，不连接模型。
  await page.route(full+"/api/agent/chat*", route => route.fulfill({
    contentType:"text/event-stream",
    body:'event: text_delta\ndata: {"text":"展柜筛选完成"}\n\nevent: done\ndata: {"messageId":"testabcdefghijk"}\n\n',
  }), {times:1});
  checkingSearch = true;
  await page.getByRole("button",{name:"我的展柜",exact:true}).click();
  await page.getByLabel("筛选藏品",{exact:false}).fill("联验公开成");
  await page.getByRole("button",{name:"仅本次读取",exact:true}).click();
  await page.getByLabel("向小乐提问").fill("盘点一下");
  const request = page.waitForRequest(r=>r.url().startsWith(full+"/api/agent/chat"));
  await page.getByRole("button",{name:"发送",exact:true}).click();
  expect((await request).postDataJSON().cabinet).toMatchObject({
    keyword:"联验公开成",physical:{total:1,items:[{name:"联验公开成品"}]},virtual:{total:0},
  });
  checkingSearch = false;
  expect(wrong).toEqual([]);
  await page.goto(full + "/me/settings");
  await expect(page.getByRole("link", {name:"返回原站"})).toHaveAttribute("href",process.env.E2E_BASE_URL + "/me/settings");
  await page.goto(full + "/me/privacy/close");
  await expect(page.getByRole("link", {name:"前往原站管理"})).toHaveAttribute("href",process.env.E2E_BASE_URL + "/me/privacy/close");
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  const detail = await page.goto(full + "/kits/gallerykit00001");
  expect(detail?.ok()).toBe(true);
  const html = await detail!.text();
  expect(html).toContain("<h1>图库测试机甲</h1>");
  expect(html).not.toContain("共享型号 gallerykit00001");
  await expect(page.locator(".lm-product h1:visible")).toHaveText("图库测试机甲");
  await page.goto(full + "/messages");
  await page.getByRole("tab", { name: "私信", exact: true }).click();
  await expect.poll(() => successes.has(site + "/api/lemo/messages/conversations")).toBe(true);
  await page.goto(full + "/cabinet");
  await expect(page.getByRole("button", { name: "编辑展柜信息" })).toBeVisible();
  await expect.poll(() => successes.has(tools + "/api/lemo/cabinet/journal")).toBe(true);
  await page.getByRole("button", { name: "编辑展柜信息" }).click();
  const settings = page.getByRole("dialog", { name: "展柜设置" });
  await settings.getByLabel("展柜名称").fill("双站联验展柜");
  const written = page.waitForResponse(r => r.url() === tools + "/api/lemo/cabinet/journal" &&
    r.request().method() === "PUT" && r.request().postData()?.includes("双站联验展柜") === true);
  await settings.getByRole("button", { name: "保存", exact: true }).click();
  const receipt = await written;
  expect(receipt.status()).toBe(200);
  expect(receipt.request().postDataJSON().owner).toBe(state.accounts.alice.id);
  expect((await receipt.json()).owner).toBe(state.accounts.alice.id);
  await page.reload();
  await expect(page.getByRole("button", { name: "编辑展柜信息" })).toHaveText("双站联验展柜");
  expect(successes.has(site + "/api/lemo/cabinet/journal")).toBe(false);
  expect(successes.has(tools + "/api/lemo/messages/conversations")).toBe(false);
  // 同一藏品，国际选择、国内只看占位并主动解除，再回国际检查。
  const itemName = "双站关联测试";
  const picker = page.getByRole("button", {name:/从模型库选择/}).first();
  const complete = page.getByRole("button", {name:/^完成/}).last();
  const editItem = page.getByRole("button", {name:"补充照片 " + itemName, exact:true}).first();
  await page.getByRole("button", {name:/^(拍照入柜|入柜)$/}).first().click();
  await page.locator("#item-name").fill(itemName);
  await picker.click();
  checkingSearch = true;
  await page.getByLabel("搜索具体型号",{exact:true}).fill("仅本站联验型号");
  const option = page.locator(".lm-kit-result").filter({hasText:"仅本站联验型号"});
  await expect(option).toBeVisible();
  await expect.poll(() => option.locator("img").evaluateAll(nodes =>
    nodes.some(img => img instanceof HTMLImageElement && img.src.startsWith("blob:") && img.naturalWidth > 0))).toBe(true);
  await page.getByRole("button", {name:"本站型号"}).click();
  await page.getByRole("button", {name:"仅本站联验型号"}).click();
  await page.getByRole("button", {name:"改件",exact:true}).click();
  await page.getByRole("button", {name:/仅本站联验改件/}).click();
  await complete.click();
  checkingSearch = false;
  const relation = tools + "/api/collections/owned_model_parts/records";
  const added = page.waitForResponse(r => r.url().startsWith(relation) && r.request().method() === "POST");
  await page.getByRole("button", {name:"保存入库",exact:true}).click();
  expect((await added).status()).toBe(200);
  await expect(page.locator("#item-name")).toBeHidden();
  await page.goto("/cabinet");
  await editItem.click();
  await expect(page.getByText(/该关联在国内版无法查看/)).toBeVisible();
  await picker.click();
  await expect(page.getByText("仅本站联验型号")).toHaveCount(0);
  await expect(page.getByText("仅本站联验改件")).toHaveCount(0);
  await expect(page.getByRole("button", {name:"移除改件 · 该关联在国内版无法查看"})).toBeVisible();
  await page.getByRole("button", {name:"移除型号 · 该关联在国内版无法查看"}).click();
  await complete.click();
  const removed = page.waitForResponse(r => r.url().startsWith(relation + "/") && r.request().method() === "DELETE");
  await page.getByRole("button", {name:"保存修改",exact:true}).click();
  expect((await removed).status()).toBe(204);
  await page.goto(full + "/cabinet");
  await editItem.click();
  await expect(page.locator("#item-modnote")).toBeVisible();
  await picker.click();
  await expect(page.getByRole("button", {name:"移除仅本站联验改件"})).toBeVisible();
  await expect(page.getByRole("button", {name:"本站型号"})).toBeVisible();
  await expect(page.getByRole("button", {name:/移除仅本站联验型号/})).toHaveCount(0);
  // 从详情快捷重新关联，不通过共享目录外键，也不清理原有改件。
  await page.goto(full + "/cabinet");
  await page.getByRole("button", {name:"藏品 " + itemName,exact:true}).first().click();
  await page.getByRole("button",{name:/关联机体/}).click();
  await page.getByRole("button",{name:"本站型号",exact:true}).click();
  const quickLink = page.waitForResponse(r => r.url().startsWith(relation) && r.request().method() === "POST");
  await page.getByRole("button",{name:/仅本站联验型号/}).click();
  const quickReceipt = await quickLink;
  expect(quickReceipt.status()).toBe(200);
  expect(quickReceipt.request().postDataJSON().siteRef).toBe("kit:sitefixture0001");
  await expect(page.getByRole("link",{name:"#仅本站联验型号",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"#仅本站联验改件",exact:true})).toBeVisible();
  // 使用已有搜索和标签页。私人关联、未入目录型号均不进入公开反查。
  checkingSearch = true;
  await page.goto(full + "/kits");
  // 默认推荐按个人偏好混排，不能假定任意型号必在首屏。按厂商核对完整可见集合。
  await expect(page.locator(".lm-catalog-count")).toContainText("共");
  await page.getByRole("button",{name:"厂商，全部厂商"}).click();
  await page.getByRole("menuitemradio",{name:"联验厂",exact:true}).click();
  await expect(page.locator(".lm-library-card")).toHaveCount(2);
  await expect(page.locator(".lm-catalog-count")).toHaveText("共 2 款");
  await expect(page.locator('.lm-library-grid:not([aria-hidden])')).toContainText("仅本站联验型号");
  await expect(page.locator('.lm-library-grid:not([aria-hidden])')).not.toContainText("联验隐藏机体");
  await expect(page.locator(".lm-library-grid:not([aria-hidden])")).toHaveCount(1);
  const scopedSearch = page.locator(".lm-search-page__kits a").filter({hasText:"仅本站联验型号"});
  await page.goto(full+"/search?q="+encodeURIComponent("仅本站联验型号 200元以内"));
  await expect(scopedSearch).toContainText("168.00");
  await page.goto(full + "/search?q=" + encodeURIComponent("仅本站联验型号"));
  await scopedSearch.click();
  await expect(page.locator("h1").filter({hasText:"仅本站联验型号"})).toBeVisible();
  await expect.poll(() => page.locator('img[alt="仅本站联验型号"]').first().evaluate((img:HTMLImageElement) =>
    img.src.startsWith("blob:") && img.naturalWidth > 0)).toBe(true);
  checkingSearch = false;
  expect(wrong).toEqual([]);
  const followBrand = page.getByRole("button",{name:"追踪联验厂",exact:true});
  await followBrand.click();
  await expect(page.getByRole("button",{name:"取消追踪联验厂",exact:true})).toBeVisible();
  const viewport = page.viewportSize()!;
  for (const width of [390,1280]) {
    await page.setViewportSize({width,height:844});
    await expect(page.locator('img[alt="仅本站联验型号"]').first()).toBeVisible();
    await expect(page.getByRole("link",{name:"发同款"})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
  await page.setViewportSize(viewport);
  const examples = page.locator('[data-tag-results="models"]');
  await expect(examples.getByText("联验公开成品", {exact:true}).first()).toBeVisible();
  await expect(examples.getByText(itemName)).toHaveCount(0);
  await expect(page.getByText("联验隐藏机体")).toHaveCount(0);
  const siteTag = new URL(page.url());
  const related = page.getByRole("navigation",{name:"标签内容"});
  await expect(related).toHaveCount(1);
  await expect(page.getByRole("group",{name:"查看同款内容"})).toHaveCount(0);
  // 同一个纠错抽屉，原站工具库不接收本站提议。
  await page.getByRole("button",{name:"补充或纠错"}).click();
  const correction = page.getByRole("dialog");
  await correction.getByLabel("查找标签").fill("白毛");
  await correction.getByRole("button",{name:"白发",exact:true}).press("Enter");
  await correction.getByRole("button",{name:"本体固有",exact:true}).click();
  const sentTag = page.waitForResponse(r=>r.url().includes("/api/lemo/kit-tags") && r.request().method()==="POST");
  await correction.getByRole("button",{name:"提交纠错"}).click();
  const tagReceipt = await sentTag;
  expect(tagReceipt.status()).toBe(200);
  expect(new URL(tagReceipt.url()).origin).toBe(site);
  expect(tagReceipt.request().postDataJSON()).toMatchObject({kit:"sitefixture0001",action:"submit"});
  await expect(page.getByText(/已提交审核，感谢/)).toBeVisible();
  const quote = {kit:"kit:sitefixture0001",platform:"jd",kind:"stock",title:"联验整盒",shop:"合成报价店铺",
    item:"12345",sku:"",tmall:false,cents:15600,variant:"标准",ship:"",captured:Date.now()};
  await page.goto(siteTag.href.split("#")[0]+"#quote="+encodeURIComponent(JSON.stringify(quote)));
  const submit = page.waitForResponse(r => r.url().startsWith(site+"/api/collections/kit_quote_reviews/records") &&
    r.request().method()==="POST");
  await page.getByRole("button",{name:"确认提交审核"}).click();
  const quoteReceipt = await submit;
  expect(quoteReceipt.status()).toBe(200);
  expect(new URL(quoteReceipt.url()).searchParams.get("siteCatalog")).toBe("1");
  expect(quoteReceipt.request().postDataJSON()).toMatchObject({kit:"sitefixture0001",status:"pending"});
  await expect(page.getByRole("link",{name:"购买渠道",exact:true})).toHaveAttribute("href","#kit-buy");
  await expect(page.locator("#kit-prices")).toContainText("168.00");
  await expect(page.locator("#kit-spec")).toContainText("联验厂");
  await expect(page.getByRole("link",{name:"发同款"})).toHaveAttribute("href","/publish?kit=kit%3Asitefixture0001");
  await expect(page.getByRole("link",{name:"参与评论"})).toHaveAttribute("href","#lm-comments");
  await page.getByRole("button",{name:"想买",exact:true}).click();
  await expect(page.getByRole("button",{name:"已加入",exact:true})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("link",{name:"想买清单",exact:true}).click();
  await page.getByRole("link",{name:"仅本站联验型号",exact:true}).click();
  await expect(page.getByRole("heading",{name:"仅本站联验型号",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"查看适配改件"}).click();
  await expect(page.getByRole("link",{name:"查看此型号资料"})).toHaveAttribute("href",siteTag.pathname+siteTag.search);
  await page.getByRole("link",{name:"查看此型号资料"}).click();
  await expect(page.getByRole("heading",{name:"仅本站联验型号",exact:true})).toBeVisible();
  // 本人已在授权步骤绑定了该型号，刷新后应恢复入柜状态。
  await page.getByRole("button",{name:"再入一盒",exact:true}).click();
  await expect(page.locator("#item-name")).toHaveValue("");
  await expect(page.getByLabel("模型标签")).toContainText("#本站型号");
  await page.goto(siteTag.href);
  for (const [label,section] of [["作品","玩家作品"],["教程","制作教程"]]) {
    const link = related.getByRole("link",{name:label,exact:true});
    await link.click();
    await expect(link).toHaveAttribute("aria-current","page");
    await expect(page.getByRole("heading",{name:"关联"+label})).toBeVisible();
    await expect(page.getByText("正在加载"+section+"…")).toHaveCount(0);
    await expect(page.getByText(section+"暂时无法加载")).toHaveCount(0);
  }
  await related.getByRole("link",{name:"改件"}).click();
  await expect(related.getByRole("link",{name:"改件"})).toHaveAttribute("aria-current","page");
  await related.getByRole("link",{name:"帖子"}).click();
  await expect(related.getByRole("link",{name:"帖子"})).toHaveAttribute("aria-current","page");
  await page.locator('section[aria-label="相关型号"] a').filter({hasText:"联验配套机体"}).click();
  await expect(page.locator("h1").filter({hasText:"联验配套机体"})).toBeVisible();
  const forbidden = await page.request.get(process.env.E2E_BASE_URL + siteTag.pathname + siteTag.search);
  expect(await forbidden.text()).not.toContain("仅本站联验型号");
  const family = full + "/tags?type=brand&value=" + encodeURIComponent("联验厂");
  await page.goto(family + "&tab=models");
  await expect(examples.getByText("联验公开成品",{exact:true}).first()).toBeVisible();
  await expect(examples.getByText(itemName)).toHaveCount(0);
  await page.goto(family + "&tab=posts");
  await expect(page.locator('[data-tag-results="posts"] strong').filter({hasText:"回环论坛模型讨论"})).toHaveCount(1);
  await page.goto(full + "/?tab=news");
  await expect(page.locator("#lm-panel-news")).toBeVisible();
  await tab("论坛").click();
  const forum = page.locator("#lm-panel-forum");
  await forum.getByText("模型讨论", { exact: true }).first().click();
  await forum.getByText("回环论坛模型讨论", { exact: true }).click();
  await expect(page).toHaveURL(/\/posts\//);
  await expect(page.getByText("回环论坛模型讨论", { exact: true }).first()).toBeVisible();
  const comment = page.locator("#comment-sample_comment");
  const more = comment.getByRole("menuitem", { name: "小乐表情" });
  await expect(comment.getByLabel("表情回应")).not.toHaveAttribute("aria-disabled", "true");
  await comment.getByLabel("表情回应").click();
  await more.click();
  const reactions = page.getByRole("dialog", { name: "用小乐表情回应" });
  await expect(reactions.getByRole("group", {name:"小乐表情"}).getByRole("button")).toHaveCount(16);
  const save = page.waitForResponse(r => r.url().startsWith(site + "/api/collections/comment_reactions/records") &&
    r.request().method() === "POST");
  await reactions.getByRole("button", { name: "小乐·好耶" }).click();
  expect((await save).status()).toBe(200);
  await page.reload();
  await expect(comment.getByRole("button", { name: "[小乐·好耶] 1 人" })).toHaveAttribute("aria-pressed", "true");
  await page.locator("button.lm-cmt__prompttext:visible").click();
  await page.getByRole("button", { name: "表情", exact: true }).click();
  const grid = page.getByRole("group", { name: "小乐表情" });
  await expect(grid.getByRole("button")).toHaveCount(16);
  await expect(grid.locator("img")).toHaveCount(16);
  await grid.locator("img").evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
  await grid.getByRole("button", { name: "小乐·好耶" }).click();
  await expect(page.getByLabel("评论输入框")).toHaveValue("[小乐·好耶]");
  await page.goto(full + "/publish");
  const form = page.locator("form").filter({ has: page.getByLabel("标题（必填）") });
  await form.getByText("制作交流", { exact: true }).click();
  await form.getByLabel("标题（必填）").fill("合成模型上色心得");
  await form.locator("#publish-content").fill("这次制作试用了两种上色方式，分享一下我的经验。");
  await form.locator(".lm-kit-trigger button").click();
  const tags = page.getByRole("dialog",{name:"站内标签"});
  await tags.getByRole("button",{name:"具体型号",exact:true}).click();
  await tags.getByRole("button",{name:"本站型号",exact:true}).click();
  await tags.getByRole("button",{name:"仅本站联验型号"}).click();
  await tags.getByRole("button",{name:/^完成/}).click();
  await expect(form.locator(".lm-kit-trigger")).toContainText("仅本站联验型号");
  const submitted = page.waitForResponse(r => r.url().startsWith(site + "/api/collections/posts/records") &&
    ["POST", "PATCH"].includes(r.request().method()) && r.request().postData()?.includes("published") === true);
  await form.getByRole("button", { name: "发布笔记" }).click();
  const post = await submitted;
  expect(post.status()).toBe(200);
  expect(await post.json()).toMatchObject({ tags:expect.arrayContaining(["乐模 型号/kit:sitefixture0001"]), kitId:"", authorId:first.id, board:"制作交流", title:"合成模型上色心得", status:"pending" });
  await page.goto("/community?manage=1");
  await page.getByRole("button", { name: "撤回社区授权" }).click();
  await page.locator(".lm-confirm-actions").getByRole("button", { name: "撤回社区授权" }).click();
  await expect(page.getByText(/授权已撤回/)).toBeVisible();
  const revoked = page.waitForResponse(r => r.url() === site + "/api/lemo/international/identity" &&
    r.request().method() === "POST");
  await page.goto(full + "/me");
  expect((await revoked).status()).toBe(401);
  await expect.poll(() => page.evaluate(() =>
    Object.keys(sessionStorage).some(k => k.startsWith("lemo.shared.v1:")))).toBe(false);
  await expect(page.getByText("LEMO号：" + first.handle)).toHaveCount(0);
  await logout(page);
  const second = await enter(state.accounts.tagReviewer);
  expect(second.id).not.toBe(first.id);
  // 查看另一位用户的公开展柜，关键词只参与本站过滤。
  await page.goto(full + "/u/" + first.handle + "/cabinet");
  await page.getByRole("button",{name:"搜索藏品",exact:true}).click();
  checkingSearch = true;
  const shelfSearch = page.getByRole("searchbox",{name:"搜索藏品"});
  await shelfSearch.fill("展柜检索仅限本站");
  await expect(page.getByText("没有符合条件的藏品")).toBeVisible();
  await shelfSearch.fill("联验公开成品");
  const publicItem = page.getByRole("button",{name:"藏品 联验公开成品",exact:true}).first();
  await expect(publicItem).toBeVisible();
  await publicItem.click();
  await expect(page.getByRole("link",{name:/查看模型资料.*仅本站联验型号/})).toHaveAttribute("href",/kit%3Asitefixture0001/);
  await expect(page.getByRole("link",{name:"我也有这款"})).toHaveAttribute("href",/collectKit=kit%3Asitefixture0001/);
  await page.getByRole("button",{name:"加入本机想买清单"}).click();
  await expect(page.getByRole("link",{name:"查看想买清单"})).toBeVisible();
  checkingSearch = false;
  expect(wrong).toEqual([]);
  await expect((await memory()).locator("textarea")).toHaveValue("");
  await expect(page.getByText("LEMO号：" + first.handle)).toHaveCount(0);
  await page.goto(full + "/cabinet");
  await expect(page.getByRole("button", { name: "编辑展柜信息" })).toBeVisible();
  await expect(page.getByText("双站联验展柜", { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  // 与改件市场测试一致，合成目录下的外部商品缩略图保持离线。
  await page.route("https://img.alicdn.com/bao/uploaded/**", route => route.abort());
  await page.route("https://img30.360buyimg.com/n7/**", route => route.abort());
  await page.goto(full + "/mod-parts");
  await page.getByRole("link", { name: "查看改件：仅本站联验改件（图文展示）", exact: true }).click();
  await expect(page).toHaveURL(/\/mod-parts\//);
  const favorite = page.locator(".lm-favorite-toggle:visible").first();
  await expect(favorite).toHaveAttribute("aria-label", "收藏");
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-label", "取消收藏");
  await page.reload();
  await expect(favorite).toHaveAttribute("aria-label", "取消收藏");
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-label", "收藏");
  // 换号后整页直达，不能在原站与本站凭据恢复前误判为游客。
  await page.goto(full + "/publish/mod-part");
  const title = page.locator("#mod-publish-title");
  await expect(title).toBeVisible();
  await expect(title).toHaveValue("");
  await title.fill("换号后首次输入");
  await expect(title).toHaveValue("换号后首次输入");
  expect(wrong).toEqual([]);
  expect(network.offenders).toEqual([]);
});

test("工具站从首页读系统通知，注销前仅管理本人历史，不加载社区或私信", async ({ page, network }) => {
  const tools = process.env.E2E_PB_URL!;
  await page.setViewportSize({ width: 1280, height: 900 });
  await loginAs(page, state.accounts.alice);
  await expect(page.locator(".lm-me__quick a[href='/notifications']")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const before = network.requests.length;
  await page.goto("/");
  const inbox = page.locator(".lm-msg-badge-wrap");
  await expect(inbox).toHaveAttribute("href", "/notifications");
  const list = page.waitForResponse(r => {
    const url = new URL(r.url());
    return r.request().method() === "GET" && url.origin === tools &&
      url.pathname === "/api/collections/notifications/records" && url.searchParams.get("perPage") === "31";
  });
  await inbox.click();
  await expect(page).toHaveURL(/\/notifications$/);
  const response = await list;
  expect(response.status()).toBe(200);
  expect(new URL(response.url()).searchParams.get("filter")).toContain('kind="system"');
  await expect(page.getByRole("button", { name: "只看未读" })).toBeVisible();
  await expect(page.getByRole("group", { name: "通知分类" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "私信" })).toHaveCount(0);

  await page.goto("/me/privacy/close");
  await page.getByRole("link", { name: /查阅历史内容/ }).click();
  await expect(page.getByRole("button", { name: "查阅本人资料" })).toBeVisible();
  await page.goto("/me/privacy/close");
  await page.getByRole("link", { name: /管理我的改件/ }).click();
  await expect(page.getByText("你还没有投稿。")).toBeVisible();
  await expect(page.locator(".lm-own-parts a[href^='/publish'], .lm-topbar a[href='/publish/mod-part']")).toHaveCount(0);

  await page.goto("/me/privacy/close");
  const key = "lemo.post.draft." + state.accounts.alice.id;
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({
    legacyId: "local_tool_draft", title: "本机旧稿", content: "只保留草稿正文",
  })), key);
  await page.getByRole("link", { name: /管理本机草稿/ }).click();
  await expect(page.getByText("只保留草稿正文")).toBeVisible();
  await expect(page.locator(".lm-draft-box a[href^='/publish']")).toHaveCount(0);
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await page.getByRole("button", { name: "确认删除" }).click();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
  expect(network.requests.slice(before).map(url => new URL(url).pathname).filter(path =>
    /^\/api\/(collections\/(posts|comments|follows|private_messages)\/|lemo\/(messages|author-posts|my-follows))/.test(path)
  )).toEqual([]);
});
