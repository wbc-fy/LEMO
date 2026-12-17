import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

for (const width of [375, 1280]) {
  test("帖子封面压缩、首屏仅一个展示档、切图按需加载 " + width, async ({ page, request }) => {
    const { id, legacyId, photo } = state.posts.search;
    expect(photo).toHaveLength(3);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const chunks: number[] = [];
    const large = new Set<string>();
    cdp.on("Network.responseReceived", ({ response }) => {
      if (response.url.includes("/_next/static/") && response.url.endsWith(".js")) chunks.push(response.status);
    });
    page.on("request", req => {
      if (req.url().includes("/" + id + "/") && req.url().includes("thumb=1080x0")) large.add(req.url());
    });
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/posts/" + legacyId);
    await page.waitForFunction(() => "next" in window);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(code => code === 200)).toBe(true);
    const gallery = page.locator(".lm-gallery--post:visible");
    const main = gallery.locator(".lm-gallery__swipe img");
    await expect(main).toHaveAttribute("src", /thumb=1080x0/);
    await expect.poll(() => main.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const thumbs = gallery.locator(".lm-gallery__thumbs img");
    await expect(thumbs).toHaveCount(3);
    await expect(thumbs.first()).toHaveAttribute("src", (await main.getAttribute("src"))!);
    const url = new URL((await main.getAttribute("src"))!);
    const bytes = async (size: number) => {
      url.searchParams.set("thumb", size + "x0");
      const res = await request.get(url.href);
      expect(res.status()).toBe(200);
      return (await res.body()).length;
    };
    const small = await bytes(640);
    const big = await bytes(1080);
    const path = "/api/post-cover/" + id + "/" + photo[0];
    const cover = await request.get(path, { maxRedirects: 0 });
    expect(cover.status()).toBe(200);
    const compressed = (await cover.body()).length;
    expect(compressed).toBeLessThan(small);
    const hit = await request.get(path, { headers: { "If-None-Match": cover.headers().etag } });
    expect(hit.status()).toBe(304);
    console.log({ width, small, big, compressed });
    expect(large.size).toBe(1);
    await gallery.getByRole("tab", { name: width < 960 ? /^第 2 张图/ : /查看第 2 张图/ }).click();
    await expect(main).toHaveAttribute("src", new RegExp(photo[1] + "[?]thumb=1080x0"));
    await expect.poll(() => large.size).toBe(2);
    await expect(gallery.locator(".lm-photo-zoom")).toHaveCount(0);
    await expect(page.getByText("点图看原图")).toHaveCount(0);
    await main.click();
    const dialog = page.getByRole("dialog", { name: "查看原图" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const note = page.locator(".lm-note-view__main");
    const kit = note.getByRole("link", { name: "图库测试机甲", exact: true });
    await expect(kit).toHaveAttribute("href", "/kits/gallerykit00001");
    await expect(note.getByText("查看关联模型资料")).toHaveCount(0);
    await expect(note.getByRole("link", { name: "#女神装置" })).toBeVisible();
    const geometry = await note.evaluate(el => ({
      text: (() => {
        // 手机正文的左右内边距在段落内部，直接量首个文字行。
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(".lm-note-view__text")!);
        return range.getClientRects()[0].left;
      })(),
      tags: [...el.querySelectorAll(".lm-note-view__tags a")].map(a => a.getBoundingClientRect().left),
      overflow: el.scrollWidth > el.clientWidth,
    }));
    expect(geometry.tags[0]).toBe(geometry.text);
    expect(Math.min(...geometry.tags)).toBeGreaterThanOrEqual(geometry.text);
    expect(geometry.overflow).toBe(false);
    await kit.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("post-" + width + ".png") });
    await kit.click();
    await expect(page).toHaveURL(/kits\/gallerykit00001$/);
    await cdp.detach();
  });
}

test("探索顶栏滚动后不露出下方商品图", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.goto("/mod-parts");
  await expect(page.locator(".lm-discovery__grid .lm-note").first()).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 420, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => {
    const bar = document.querySelector(".lm-explore-header")!.getBoundingClientRect();
    const filters = document.querySelector(".lm-discovery__head")!.getBoundingClientRect();
    return window.scrollY > 0 && filters.top < bar.bottom && filters.top >= bar.bottom - 2;
  })).toBe(true);
  await page.screenshot({ path: test.info().outputPath("explore.png") });
});
