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
    await cdp.detach();
  });
}
