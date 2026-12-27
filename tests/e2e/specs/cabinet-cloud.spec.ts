import { test, expect } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";

test("展柜同步、访客响应白名单、跨账号隔离与撤回", async ({ page, request }) => {
  const origin = process.env.E2E_PB_URL!;
  const journal = origin + "/api/lemo/cabinet/journal";
  const { bob, alice } = state.accounts;
  const auth = async (account: typeof bob) => {
    const r = await request.post(origin + "/api/collections/users/auth-with-password", {
      data: { identity: account.handle, password: account.password },
    });
    expect(r.ok()).toBeTruthy();
    return { Authorization: (await r.json()).token };
  };
  const headers = await auth(bob),
    outsider = await auth(alice);
  const owner = bob.id,
    legacyId = "om_cloudtest";
  const models = origin + "/api/collections/owned_models/records";
  const model = await request.post(models, {
    headers,
    data: {
      ownerId: owner,
      legacyId,
      modelName: "云端试作机", isPublic: true,
      kitId: "gallerykit00001",
      status: "display",
      addedAt: new Date().toISOString(),
      cover: { gradient: ["#123456", "#234567"] },
      price: 987654,
      note: "secret-model",
    },
  });
  expect(model.ok(), await model.text()).toBeTruthy();
  const row = await model.json();
  const start = await (await request.get(journal, { headers })).json();
  const entry = {
    id: "entry",
    type: "素组",
    date: "2026-12-17",
    public: true,
    text: "公开进展",
    extra: "secret-key",
  };
  const payload = {
    name: "云端工坊",
    intro: "公开简介",
    favorites: [legacyId],
    tributes: { [legacyId]: { label: "入坑之作", caption: "第一次喷涂" } },
    following: [],
    virtual: [],
    art: {},
    tags: { [legacyId]: ["展品"] },
    albums: [{ id: "album", title: "secret-album", intro: "", ids: [legacyId], published: false }],
    stories: { [legacyId]: { text: "secret-story", images: [], public: false } },
    boxes: {
      [legacyId]: [
        {
          status: "display",
          kind: "拼装",
          date: "",
          channel: "secret-shop",
          stage: "",
          memo: "secret-memo",
          price: 987654,
          photo: "data:image/png;base64,cHJpdmF0ZQ==",
          logs: [entry, { ...entry, public: false, text: "secret-log" }],
        },
      ],
    },
    plans: { kit: { rank: "很想要", budget: "secret-budget", pre: false } },
    goals: { group: ["secret-goal"] },
  };
  const put = (version: number, h = headers) =>
    request.put(journal, { headers: h, data: { owner, version, payload: JSON.stringify(payload) } });
  expect((await request.get(journal)).status()).toBe(401);
  expect((await put(start.version, outsider)).status()).toBe(403);
  expect((await put(start.version)).ok()).toBeTruthy();
  expect((await put(start.version)).status()).toBe(409);
  const direct = await request.get(origin + "/api/collections/cabinet_journals/records", {
    headers: outsider,
  });
  expect(direct.ok()).toBeFalsy();
  const other = await (await request.get(journal + "?owner=" + owner, { headers: outsider })).json();
  expect(other.owner).toBe(alice.id);
  expect(other.payload).not.toContain("secret-");
  const fresh = await (await request.get(journal, { headers: await auth(bob) })).json();
  expect(JSON.parse(fresh.payload)).toEqual(payload);
  const url = origin + "/api/lemo/cabinet/showcase?owner=" + owner;
  const response = await request.get(url);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const data = await response.json();
  expect(data.view.boxes[legacyId]).toEqual([
    { logs: [{ id: "entry", type: "素组", date: "2026-12-17", public: true, text: "公开进展" }] },
  ]);
  expect(JSON.stringify(data)).not.toMatch(/secret-|987654|cHJpdmF0ZQ/);
  for (const h of [headers, outsider])
    expect(await (await request.get(url, { headers: h })).json()).toEqual(data);
  const broken: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/") && r.status() >= 400) broken.push(r.url());
  });
  await loginAs(page, bob);
  await page.goto("/cabinet");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(broken).toEqual([]);
  await expect(page.getByRole("button", { name: "编辑展柜信息" })).toHaveText("云端工坊");
  // 离线草稿不能被分享，另一设备更新后必须先解决冲突。
  const share = page.getByRole("group", { name: "展柜操作" }).getByRole("button", { name: "分享" });
  await page.route(journal, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 503, json: { message: "offline" } })
      : route.continue(),
  );
  await page.getByRole("button", { name: "编辑展柜信息" }).click();
  const settings = page.getByRole("dialog", { name: "展柜设置" });
  await settings.getByLabel("展柜名称").fill("未同步的本机版");
  await settings.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "展柜未同步" })).toBeVisible();
  await share.click();
  await expect(page.getByRole("button", { name: "复制展柜链接" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "预览访客视角" })).toBeDisabled();
  await page.unroute(journal);
  payload.intro = "另一设备的公开介绍";
  expect((await put(fresh.version)).ok()).toBeTruthy();
  await page.getByRole("button", { name: "重试同步" }).click();
  await page.getByRole("button", { name: "采用云端版本", exact: true }).click();
  await page.locator(".lm-confirm-actions").getByRole("button", { name: "采用云端版本" }).click();
  await expect(page.getByText("另一设备的公开介绍", { exact: true })).toBeAttached();
  await expect(page.getByRole("button", { name: /海报|全柜合影/ })).toHaveCount(0);
  await page.getByRole("button", { name: "预览访客视角" }).click();
  const path = "/u/" + bob.handle + "/cabinet";
  await expect(page).toHaveURL(path);
  await expect(page.getByRole("button", { name: "关于展柜" })).toHaveText("云端工坊");
  await logout(page);
  const publicPage = await page.goto(path);
  const html = await publicPage!.text();
  expect(html).toContain("公开进展");
  expect(html).not.toMatch(/secret-|987654|cHJpdmF0ZQ|未同步的本机版/);
  await expect(page.getByRole("button", { name: "关于展柜" })).toHaveText("云端工坊");
  expect(data.view.favorites).toEqual([legacyId]);
  await expect(page.getByText("镇柜之宝", { exact: true })).toHaveCount(0);
  await expect(page.getByText("入坑之作", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "藏品 云端试作机", exact: true }).click();
  await page.getByRole("link", { name: "我也有这款" }).click();
  await expect(page).toHaveURL(/login\?returnTo=/);
  const form = page.locator("form.lm-auth__form");
  await form.getByLabel("用户名 / 邮箱").fill(alice.handle);
  await form.getByLabel("密码", { exact: true }).fill(alice.password);
  await form.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "同款入柜" })).toContainText("图库测试机甲");
  await page.getByRole("button", { name: "填写入柜资料" }).click();
  await expect(page.locator("#item-name")).toHaveValue(/图库测试机甲/);
  await expect(page.locator(".lm-mpp-thumb")).toHaveCount(0);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(page.locator("#item-name")).toBeHidden();
  const saved = await (
    await request.get(models, {
      headers: outsider,
      params: { filter: 'ownerId="' + alice.id + '" && kitId="gallerykit00001"' },
    })
  ).json();
  expect(saved.items).toHaveLength(1);
  expect(JSON.stringify(saved.items)).not.toContain("secret-");
  // 从同款入柜回到自己的展柜，主题应引用新藏品，不能串入来源展柜的档案。
  const sets = page.getByRole("tablist", { name: "展柜分区" }).getByRole("tab", { name: "收藏集", exact: true });
  await sets.click();
  await expect(page).toHaveURL("/cabinet");
  await page.getByRole("button", { name: "新建主题收藏集" }).click();
  const editor = page.getByRole("dialog", { name: "新建主题收藏集" });
  const title = "我的同款私藏";
  await editor.getByLabel("名称", { exact: true }).fill(title);
  await editor.getByRole("button", { name: saved.items[0].modelName, exact: true }).click();
  await expect(editor.getByText("已选 1 件")).toBeVisible();
  const synced = page.waitForResponse((r) => r.url() === journal && r.request().method() === "PUT");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  expect((await synced).ok()).toBeTruthy();
  const own = await (await request.get(journal, { headers: outsider })).json();
  expect(own.owner).toBe(alice.id);
  expect(JSON.parse(own.payload).albums[0]).toMatchObject({
    title, published: false, ids: [saved.items[0].legacyId || saved.items[0].id],
  });
  await page.reload();
  await sets.click();
  await expect(page.getByRole("dialog", { name: "同款入柜" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /我的同款私藏.*1 件.*仅自己/ })).toBeVisible();
  const visitor = await request.get(origin + "/api/lemo/cabinet/showcase?owner=" + alice.id, { headers });
  expect(visitor.ok()).toBeTruthy();
  expect(await visitor.text()).not.toContain(title);
  await request.delete(models + "/" + saved.items[0].id, { headers: outsider });
  await page.goto(path);
  await expect(page.getByRole("button", { name: "关于展柜" })).toHaveText("云端工坊");
  expect((await (await request.get(url)).json()).view.boxes).toEqual(data.view.boxes);
  entry.public = false;
  expect((await put(fresh.version + 1)).ok()).toBeTruthy();
  expect((await (await request.get(url)).json()).view.boxes).toEqual({});
  await request.delete(models + "/" + row.id, { headers });
  expect((await (await request.get(url)).json()).view.favorites).toEqual([]);
});

test("心愿单回跳只消费一次，系统返回后刷新保留其他参数且不写入", async ({ page }) => {
  await loginAs(page, state.accounts.raceOld);
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "PUT" && req.url().endsWith("/api/lemo/cabinet/journal")) writes.push(req.url());
  });
  await page.goto("/cabinet?from=gallery&wishKit=gallerykit00001#view");
  const sheet = page.getByRole("dialog", { name: "加入心愿单" });
  await expect(sheet.getByRole("button", { name: "确认加入私人心愿单" })).toBeEnabled();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL("/cabinet?from=gallery#view");
  await page.reload();
  await expect(page.getByRole("tablist", { name: "展柜分区" })).toBeVisible();
  await expect(sheet).toHaveCount(0);
  expect(writes).toEqual([]);
});
