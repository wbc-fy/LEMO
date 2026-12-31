import { test, expect } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";
import { fetchFromPb, pbRouteMatcher } from "../support/pb-route";

for (const width of [360, 390, 960, 1280]) {
  test(`新增和编辑藏品保存时只显示文字（${width}）`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 360 ? 640 : 844 });
    await loginAs(page, state.accounts.raceNew);
    const chunks: number[] = [];
    page.on("response", r => { if (r.url().includes("/_next/static/chunks/")) chunks.push(r.status()); });
    await page.goto("/cabinet");
    await page.waitForFunction(() => "next" in window);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(status => status === 200)).toBe(true);
    const name = "保存反馈" + width;
    const input = page.locator("#item-name");

    async function save(label: string, method: string) {
      // 暂停写请求，避免本地响应过快而错过保存状态。
      const records = "**/collections/owned_models/records" + (method === "POST" ? "*" : "/*");
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      await page.route(records, async route => {
        if (route.request().method() === method) await pending;
        await route.fallback();
      });
      try {
        await page.getByRole("button", { name: label, exact: true }).click();
        const busy = page.getByRole("button", { name: "保存中…", exact: true });
        await expect(busy).toBeDisabled();
        await expect(busy).toHaveAttribute("aria-busy", "true");
        await busy.screenshot({ path: "e2e-artifacts/cabinet-save-" + width + "-" + method + ".png" });
        await expect(busy.locator(".lm-btn__spinner")).toHaveCount(0);
      } finally {
        release();
      }
      await expect(input).toBeHidden();
    }

    await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
    await input.fill(name);
    await save("保存入库", "POST");
    await page.reload();
    await page.getByRole("button", { name: "补充照片 " + name, exact: true }).first().click();
    await input.fill(name + "修改");
    if (width === 390 || width === 1280) {
      await page.route("**/collections/owned_models/records/*", route => route.request().method() === "PATCH"
        ? route.fulfill({ status: 503, json: { message: "暂时不可用" } }) : route.fallback(), { times: 1 });
      await page.getByRole("button", { name: "保存修改", exact: true }).click();
      await expect(page.locator(".lm-toast").filter({ hasText: "文字草稿已存本机" })).toBeVisible();
      await expect(input).toHaveValue(name + "修改");
      await page.reload();
      await page.getByRole("button", { name: "补充照片 " + name, exact: true }).first().click();
      await expect(input).toHaveValue(name);
      const restore = page.getByRole("button", { name: "恢复文字草稿" });
      await expect(restore).toBeVisible();
      const background = () => restore.evaluate(el => getComputedStyle(el).backgroundColor);
      const before = await background();
      const press = (type: string, x = 0) => restore.dispatchEvent(type, {
        pointerType: "touch", isPrimary: true, pointerId: 1, clientX: x,
      });
      await press("pointerdown");
      await expect(restore).toHaveCSS("scale", "0.98");
      expect(await background()).toBe(before);
      await press("pointermove", 30);
      await expect(restore).not.toHaveAttribute("data-lm-pressed", "");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await press("pointerdown");
      await expect(restore).toHaveCSS("scale", "1");
      await press("pointercancel");
      expect(await background()).toBe(before);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await restore.click();
      await expect(input).toHaveValue(name + "修改");
    }
    await save("保存修改", "PATCH");
  });
}

test("批量入柜部分断网，重试只上传待处理的一件", async ({ page }) => {
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await page.getByRole("button", { name: "资料库与批量入柜" }).click();
  const dialog = page.getByRole("dialog", { name: "资料库与批量入柜" });
  const tiles = dialog.locator('button[aria-pressed="false"][aria-label]:enabled');
  const names: string[] = [];
  for (let i = 0; i < 2; i++) {
    await expect(tiles.first()).toBeVisible();
    names.push((await tiles.first().getAttribute("aria-label"))!);
    await tiles.first().click();
    await expect(dialog.getByText("已选 " + (i + 1) + " 款")).toBeVisible();
  }
  await page.getByRole("button", { name: "核对清单" }).click();
  const ids: string[] = [];
  const changes: string[] = [];
  page.on("request", (req) => {
    if (/\/collections\/owned_models\/records\//.test(req.url()) && ["PATCH", "DELETE"].includes(req.method())) {
      changes.push(req.method());
    }
  });
  let queuedName = "";
  await page.route("**/collections/owned_models/records*", async route => {
    const req = route.request();
    if (req.method() === "POST") {
      ids.push(req.postDataJSON().legacyId);
      if (ids.length === 2) {
        queuedName = req.postDataJSON().modelName;
        return route.fulfill({ status: 503, json: { message: "临时故障" } });
      }
    }
    await route.fallback();
  });
  await page.getByRole("button", { name: "确认入柜" }).click();
  await expect(page.locator(".lm-toast").filter({ hasText: "已入柜 1 款，1 款已存本机待上传" })).toBeVisible();
  await expect(page.getByText(/1 件待上传/)).toBeVisible();
  // 快捷菜单与详情共用待上传保护，不能先报删除成功，再由原队列重新创建。
  expect(names).toContain(queuedName);
  const pending = page.getByRole("button", { name: "藏品 " + queuedName, exact: true });
  const menu = page.getByRole("dialog", { name: "藏品操作" });
  await pending.press("Shift+F10");
  await menu.getByRole("button", { name: "删除藏品" }).click();
  // Radix 另有一份读屏播报。只检查提示条，重复的可见提示仍应使断言失败。
  const toast = page.locator(".lm-toast");
  await expect(toast.filter({ hasText: "藏品还在待上传队列中，请同步后再删除" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "删除藏品？" })).toHaveCount(0);
  await pending.click({ button: "right" });
  await menu.getByRole("button", { name: "编辑藏品" }).click();
  await expect(toast.filter({ hasText: "藏品还在待上传队列中，请同步后再编辑" })).toBeVisible();
  await expect(page.locator("#item-name")).toBeHidden();
  expect(changes).toEqual([]);
  await expect(page.getByText(/1 件待上传/)).toBeVisible();
  await page.getByRole("button", { name: "立即同步" }).click();
  await expect(page.getByText(/1 件待上传/)).toHaveCount(0);
  expect(ids).toHaveLength(3);
  expect(ids[1]).not.toBe(ids[0]);
  expect(ids[2]).toBe(ids[1]);
  for (const name of names) await expect(page.getByRole("button", { name: "藏品 " + name, exact: true })).toHaveCount(1);
  await pending.press("Shift+F10");
  await menu.getByRole("button", { name: "删除藏品" }).click();
  await page.getByRole("dialog", { name: "删除藏品？" }).getByRole("button", { name: "取消" }).click();
  expect(changes).toEqual([]);
  await page.reload();
  for (const name of names) await expect(page.getByRole("button", { name: "藏品 " + name, exact: true })).toHaveCount(1);
  await pending.press("Shift+F10");
  await menu.getByRole("button", { name: "删除藏品" }).click();
  await page.getByRole("dialog", { name: "删除藏品？" }).getByRole("button", { name: "删除藏品", exact: true }).click();
  await expect(page.getByText("藏品已删除", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "藏品 " + names.find(n => n !== queuedName), exact: true })).toBeVisible();
  await expect(pending).toHaveCount(0);
  expect(ids).toHaveLength(3);
  expect(changes).toEqual(["DELETE"]);
});

test("待上传入柜重开后仍归原账号，切号不代传，回到本人只确认一次", async ({ page }) => {
  const owner = state.accounts.raceNew;
  const name = "仅本人的待同步藏品";
  const tile = page.getByRole("button", { name: "藏品 " + name, exact: true });
  const pending = page.getByText(/1 件待上传/);
  let unavailable = true;
  const writes: string[] = [];
  const accepted: string[] = [];
  await page.route("**/collections/owned_models/records*", async route => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    const { ownerId, legacyId } = req.postDataJSON();
    writes.push(ownerId);
    if (unavailable) return route.fulfill({ status: 503, json: {} });
    accepted.push(legacyId);
    return route.fallback();
  });
  await loginAs(page, owner);
  await page.goto("/cabinet");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await page.locator("#item-name").fill(name);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(pending).toBeVisible();
  await page.reload();
  await expect(tile).toBeVisible();
  await expect(pending).toBeVisible();
  await logout(page);
  const attempts = writes.length;
  expect(attempts).toBeGreaterThan(0);
  await loginAs(page, state.accounts.raceOld);
  await page.goto("/cabinet");
  await expect(page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first()).toBeVisible();
  await expect(tile).toHaveCount(0);
  await expect(pending).toHaveCount(0);
  expect(writes).toHaveLength(attempts);
  await logout(page);
  unavailable = false;
  await loginAs(page, owner);
  await page.goto("/cabinet");
  await expect(tile).toBeVisible();
  await expect(pending).toHaveCount(0);
  await page.reload();
  await expect(tile).toHaveCount(1);
  expect(new Set(writes)).toEqual(new Set([owner.id]));
  expect(accepted).toHaveLength(1);
});

test("旧藏品升级遇到回执丢失，重启查重且不重放已确认记录", async ({ page }) => {
  const { raceNew: owner, raceOld: other } = state.accounts;
  await loginAs(page, owner);
  const key = "lemo.migrated.v2:" + owner.id;
  const old = { ownerId: owner.id, status: "sealed", addedAt: "2025-06-01", isPublic: false };
  const source = [
    { ...old, id: "old-a", modelName: "旧藏品甲" },
    { ...old, id: "old-b", modelName: "旧藏品乙", status: "building" },
    { ...old, id: "old-c", modelName: "旧藏品丙", ownerId: other.id },
    { ...old, id: "old-d", modelName: "旧藏品丁", ownerId: "" },
  ];
  await page.evaluate(({ key, source }) => {
    localStorage.setItem("lemo.cabinet.added", JSON.stringify(source));
    localStorage.removeItem(key);
  }, { key, source });
  const receipts: string[] = [];
  await page.route(pbRouteMatcher("/api/collections/owned_models/records"), async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await fetchFromPb(route);
    expect(response.ok()).toBe(true);
    const row = await response.json();
    expect(row.ownerId).toBe(owner.id);
    receipts.push(row.legacyId + ":" + row.status);
    if (row.legacyId === "old-b") return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ response });
  });
  const progress = () => page.evaluate(k => localStorage.getItem(k), key);
  await page.goto("/cabinet");
  await expect(page.getByRole("button", { name: "藏品 旧藏品甲", exact: true })).toBeVisible();
  await expect.poll(progress).toBe('["owned_models:old-b"]');
  await page.reload();
  await expect.poll(progress).toBe("[]");
  await page.reload();
  await expect(page.getByRole("button", { name: "藏品 旧藏品乙", exact: true })).toHaveCount(1);
  expect(receipts).toEqual(["old-a:display", "old-b:stash"]);
  expect(await page.evaluate(() => localStorage.getItem("lemo.cabinet.added"))).toBe(JSON.stringify(source));
});

test("编辑断网后可恢复九张照片、文字和封面，重试后只保留一份", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  await page.waitForFunction(() => "next" in window);
  const name = "离线相册测试";
  const input = page.locator("#item-name");
  const note = page.locator("#item-note");
  const save = page.getByRole("button", { name: "保存修改", exact: true });
  const thumbs = page.locator(".lm-mpp-thumb");
  const supplement = page.getByRole("button", { name: "补充照片 " + name, exact: true });
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await input.fill(name);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(input).toBeHidden();
  await page.reload();
  await supplement.click();
  await note.fill("九张照片一起恢复");
  const files = ["cabinet/gt", "cabinet/blue", "cabinet/comet", "cabinet/samurai", "demo-parts/mp1",
    "demo-parts/mp2", "demo-parts/mp3", "toolbox/lm01-preview", "mascot/idle"].map(path => "public/" + path + ".webp");
  await page.locator("input.lm-mpp-file-input").first().setInputFiles(files);
  await expect(thumbs).toHaveCount(9);
  await thumbs.nth(6).click();
  await expect(thumbs.nth(6)).toHaveAttribute("aria-pressed", "true");
  const sources = () => thumbs.locator("img").evaluateAll(images => images.map(i => i.getAttribute("src")));
  const before = await sources();
  expect(before).toHaveLength(9);
  expect(new Set(before).size).toBe(9);
  await page.context().setOffline(true);
  try {
    await save.click();
    await expect(page.locator(".lm-toast").filter({ hasText: "文字和照片已存本机" })).toBeVisible();
    await expect(input).toHaveValue(name);
  } finally {
    await page.context().setOffline(false);
  }
  await page.reload();
  await supplement.click();
  const restore = page.getByRole("button", { name: "恢复图文草稿" });
  await expect(restore).toBeVisible();
  await expect(save).toBeDisabled();
  await restore.click({ trial: true });
  await page.screenshot({ path: "e2e-artifacts/cabinet-draft-restore.png", animations: "disabled" });
  await restore.click();
  await expect(note).toHaveValue("九张照片一起恢复");
  await expect(thumbs).toHaveCount(9);
  expect(await sources()).toEqual(before);
  await expect(thumbs.nth(6)).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "e2e-artifacts/cabinet-nine-restored.png", animations: "disabled" });
  const receipt = page.waitForResponse(r => {
    const request = r.request();
    return request.method() === "PATCH" && r.url().includes("/collections/owned_models/records/") &&
      request.headers()["content-type"]?.includes("application/json") && !!request.postDataJSON()?.cover?.photo;
  });
  await save.click();
  const row = await (await receipt).json();
  expect(row.modelName).toBe(name);
  expect(row.craftNote).toBe("九张照片一起恢复");
  expect(row.photo).toHaveLength(9);
  expect(row.cover.photo).toBe(row.photo[6]);
  await expect(input).toBeHidden();
  await page.reload();
  const tile = page.getByRole("button", { name: "藏品 " + name, exact: true });
  await expect(tile).toHaveCount(1);
  await tile.click();
  const detail = page.getByRole("dialog", { name: "藏品详情" });
  await detail.getByRole("button", { name: "更多藏品操作" }).click();
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await expect(note).toHaveValue("九张照片一起恢复");
  await expect(thumbs).toHaveCount(9);
  await expect(thumbs.nth(6)).toHaveAttribute("aria-pressed", "true");
  await expect(restore).toHaveCount(0);
});

test("还没按保存就断网，重开时保留图文，联网不自动改动云端", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  const name = "断网自动保存";
  const input = page.locator("#item-name");
  const note = page.locator("#item-note");
  const supplement = page.getByRole("button", { name: "补充照片 " + name, exact: true });
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await input.fill(name);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(input).toBeHidden();
  await page.reload();
  await supplement.click();
  await note.fill("掉线前");
  await page.locator("input.lm-mpp-file-input").first().setInputFiles("public/cabinet/blue.webp");
  await expect(page.locator(".lm-mpp-thumb")).toHaveCount(1);
  const writes: string[] = [];
  page.on("request", r => {
    if (r.method() === "PATCH" && r.url().includes("/collections/owned_models/records/")) writes.push(r.url());
  });
  await page.context().setOffline(true);
  try {
    const saved = page.getByText("草稿已存本机", { exact: true });
    await expect(saved).toBeVisible();
    await note.fill("掉线后继续写");
    await expect(saved).toBeVisible();
  } finally {
    await page.context().setOffline(false);
  }
  await page.reload();
  await supplement.click();
  const restore = page.getByRole("button", { name: "恢复图文草稿" });
  const skip = page.getByRole("button", { name: "使用当前内容" });
  for (const button of [restore, skip]) {
    await expect(button).toBeVisible();
    // dispatchEvent 不等照片读取结束，禁用期间的触摸会被 useTouchPress 正确忽略。
    await expect(button).toBeEnabled();
    const press = (type: string, x = 0) => button.dispatchEvent(type, {
      pointerType: "touch", isPrimary: true, pointerId: 1, clientX: x,
    });
    const color = await button.evaluate(el => getComputedStyle(el).backgroundColor);
    await press("pointerdown");
    await expect(button).toHaveCSS("scale", "0.98");
    await expect(button).toHaveCSS("background-color", color);
    await press("pointermove", 35);
    await expect(button).not.toHaveAttribute("data-lm-pressed", "");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await press("pointerdown");
    await expect(button).toHaveCSS("scale", "1");
    await press("pointercancel");
    await page.emulateMedia({ reducedMotion: "no-preference" });
  }
  await skip.click();
  await expect(restore).toHaveCount(0);
  await expect(note).toHaveValue("");
  await page.reload();
  await supplement.click();
  await restore.click();
  await expect(note).toHaveValue("掉线后继续写");
  await expect(page.locator(".lm-mpp-thumb")).toHaveCount(1);
  expect(writes).toHaveLength(0);
});

test("文字、相册、封面分步失败，已确认的照片不再上传", async ({ page }) => {
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  const name = "断点重试测试";
  const input = page.locator("#item-name");
  const save = page.getByRole("button", { name: "保存修改", exact: true });
  const thumbs = page.locator(".lm-mpp-thumb");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await input.fill(name);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(input).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "补充照片 " + name, exact: true }).click();
  await page.locator("#item-note").fill("相册稍后继续");
  await page.locator("input.lm-mpp-file-input").first().setInputFiles(["public/cabinet/blue.webp", "public/cabinet/gt.webp"]);
  await expect(thumbs).toHaveCount(2);
  await thumbs.last().click();
  let uploads = 0, failedCover = false;
  await page.route("**/collections/owned_models/records/*", async route => {
    const req = route.request();
    if (req.method() === "PATCH") {
      if (req.headers()["content-type"]?.includes("multipart/form-data")) {
        if (++uploads === 1) return route.fulfill({ status: 503, json: {} });
      } else if (uploads === 2 && !failedCover) {
        failedCover = true;
        return route.fulfill({ status: 503, json: {} });
      }
    }
    await route.fallback();
  });
  await save.click();
  await expect(page.locator(".lm-toast").filter({ hasText: "文字已保存" })).toBeVisible();
  await expect(thumbs).toHaveCount(2);
  await save.click();
  await expect(page.locator(".lm-toast").filter({ hasText: "照片已上传，封面未确认" })).toBeVisible();
  expect(failedCover).toBe(true);
  const open = async () => {
    await page.reload();
    await page.getByRole("button", { name: "藏品 " + name, exact: true }).click();
    await page.getByRole("button", { name: "更多藏品操作" }).click();
    await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
    await expect(page.locator("#item-note")).toHaveValue("相册稍后继续");
  };
  await open();
  await page.getByRole("button", { name: "恢复图文草稿" }).click();
  await expect(thumbs).toHaveCount(2);
  await expect(thumbs.last()).toHaveAttribute("aria-pressed", "true");
  await save.click();
  await expect(input).toBeHidden();
  await open();
  await expect(thumbs).toHaveCount(2);
  await expect(thumbs.last()).toHaveAttribute("aria-pressed", "true");
  expect(uploads).toBe(2);
});

test("本机拒绝写入图文稿时不误报成功，保留表单可直接重试", async ({ page }) => {
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  const name = "存储不足测试";
  const input = page.locator("#item-name");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await input.fill(name);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(input).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "补充照片 " + name, exact: true }).click();
  await page.locator("#item-note").fill("还在页面里");
  await page.locator("input.lm-mpp-file-input").first().setInputFiles("public/cabinet/blue.webp");
  await expect(page.locator(".lm-mpp-thumb")).toHaveCount(1);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, key) {
      if (String(key).startsWith("edit:")) throw new DOMException("full", "QuotaExceededError");
      return put.call(this, value, key);
    };
  });
  const save = page.getByRole("button", { name: "保存修改", exact: true });
  await page.context().setOffline(true);
  try {
    await save.click();
    await expect(page.locator(".lm-toast").filter({ hasText: "本机存储不足或不可用" })).toBeVisible();
    await expect(page.locator(".lm-toast").filter({ hasText: "已存本机" })).toHaveCount(0);
    await expect(page.locator(".lm-mpp-thumb")).toHaveCount(1);
    await expect(page.locator("#item-note")).toHaveValue("还在页面里");
  } finally {
    await page.context().setOffline(false);
  }
  await save.click();
  await expect(input).toBeHidden();
});
