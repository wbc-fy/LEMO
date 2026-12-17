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
      modelName: "云端试作机",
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
  for (const [action, width] of [
    ["人生三柜海报", 390],
    ["全柜合影", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole("button", { name: action }).click();
    const proof = page.getByRole("img", { name: "海报预览" });
    await expect(proof).toBeVisible();
    await page.getByRole("button", { name: "深色展厅" }).click();
    await page.getByRole("button", { name: /附上公开展柜二维码/ }).click();
    await page.getByLabel("海报标题").fill("收藏纪念");
    await expect(proof).toBeVisible();
    await expect.poll(() => proof.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1080);
    const save = page.waitForEvent("download");
    await page.getByRole("button", { name: /保存高清海报/ }).click();
    expect((await save).suggestedFilename()).toBe("收藏纪念-1.png");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "分享展柜" })).toBeVisible();
  }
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
  await expect(page.getByText("入坑之作", { exact: true })).toBeVisible();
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
  await request.delete(models + "/" + saved.items[0].id, { headers: outsider });
  await page.goto(path);
  await expect(page.getByRole("button", { name: "关于展柜" })).toHaveText("云端工坊");
  entry.public = false;
  expect((await put(fresh.version + 1)).ok()).toBeTruthy();
  expect((await (await request.get(url)).json()).view.boxes).toEqual({});
  await request.delete(models + "/" + row.id, { headers });
  expect((await (await request.get(url)).json()).view.favorites).toEqual([]);
});
