import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";
test("跨品牌外观推荐：核验、浏览、跳转与撤销失效", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Runtime.enable");
  const chunks: number[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/chunks/") && r.url().includes(".js"))
      chunks.push(r.status());
  });
  await loginAs(page, state.accounts.tagReviewer);
  await expect
    .poll(() => page.evaluate(() => !!Reflect.get(window, "next")))
    .toBe(true);
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks.every((s) => s === 200 || s === 304)).toBe(true);
  const token = await page.evaluate(
    () => JSON.parse(localStorage.getItem("lemo.pb.auth")!).token,
  );
  const headers = { Authorization: token };
  const a = "cnmodel00000002",
    b = "bandai002316367";
  async function edit(id: string, action: string) {
    const row = (
      await (
        await page.request.get("/api/kit-tags?fresh=1&id=" + id, { headers })
      ).json()
    ).items[0];
    const changes = ["weapon.greatsword", "armor.heavy"].map((tagId) => ({
      tagId,
      scope: "intrinsic",
      polarity: "present",
    }));
    const r = await page.request.post(
      process.env.E2E_PB_URL + "/api/lemo/kit-tags",
      {
        headers,
        data: {
          kit: id,
          action,
          head: row.head,
          edition: row.editionKey,
          changes,
        },
      },
    );
    expect(r.ok()).toBeTruthy();
    await page.request.get("/api/kit-tags?fresh=1&id=" + id, { headers });
  }
  await edit(a, "apply");
  await edit(b, "apply");
  let removed = false;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/kits/" + a);
    const panel = page.getByRole("region", { name: "跨品牌相似款" });
    await expect(panel.getByText("共同特征 · 巨剑、重装甲")).toBeVisible();
    await expect(panel.locator("a")).toHaveAttribute("href", "/kits/" + b);
    const memory = () =>
      page.evaluate(
        () =>
          Object.keys(localStorage)
            .filter((k) => k.startsWith("lemo.discovery.views.v1."))
            .flatMap((k) => JSON.parse(localStorage.getItem(k)!))
            .find((v) => v.id === "kit:cnmodel00000002")?.look,
      );
    await expect.poll(memory).toMatchObject({ matches: [{ id: b }] });
    expect(JSON.stringify(await memory())).not.toContain("巨剑");
    for (const width of [360, 390, 960, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
    }
    const card = panel.locator("a");
    await page.setViewportSize({ width: 360, height: 600 });
    await card.scrollIntoViewIfNeeded();
    const touch = (type: string, x = 0) => card.dispatchEvent(type, {
      pointerType: "touch", isPrimary: true, pointerId: 1, clientX: x,
    });
    await touch("pointerdown");
    await touch("pointerup");
    await expect(card).not.toHaveAttribute("data-lm-pressed", "");
    await touch("pointerdown");
    await expect(card).toHaveCSS("scale", "0.98");
    await touch("pointermove", 30);
    await touch("pointercancel");
    await expect(card).not.toHaveAttribute("data-lm-pressed", "");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await touch("pointerdown");
    await expect(card).toHaveCSS("scale", "1");
    await touch("pointerup");
    // 暂停记录后仍能看公开相似款，但不会为新访问写入偏好。
    await page.evaluate(() => localStorage.setItem("lemo.search.paused.v1", "1"));
    await page.clock.install();
    await card.click();
    await expect(page).toHaveURL(/kits\/bandai002316367$/);
    await expect(panel.locator("a")).toHaveAttribute("href", "/kits/" + a);
    await page.clock.fastForward(3500);
    expect(await page.evaluate(id => Object.keys(localStorage)
      .filter(k => k.startsWith("lemo.discovery.views.v1."))
      .some(k => JSON.parse(localStorage.getItem(k)!).some(
        (v: {id: string}) => v.id === "kit:" + id,
      )), b)).toBe(false);
    await edit(b, "undo");
    removed = true;
    const r = await page.request.get("/api/kits/similar?id=" + a);
    expect((await r.json()).items).toEqual([]);
  } finally {
    await edit(a, "undo");
    if (!removed) await edit(b, "undo");
  }
});
