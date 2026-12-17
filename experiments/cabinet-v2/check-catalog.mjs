import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
const browser = await chromium.launch();
const tmp = await mkdtemp(join(tmpdir(), "lemo-library-"));
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
function monitor(p) {
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message.slice(0, 120));
  });
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  p.setDefaultTimeout(25000);
}
monitor(page);
const click = (a, id) =>
  page
    .locator(
      (a === "kitInfo" ? "dialog " : "") +
        '[data-act="' +
        a +
        '"]' +
        (id === undefined ? "" : '[data-id="' + id + '"]'),
    )
    .first()
    .click();
const snap = async (name) => {
  if (!process.argv[3]) return;
  await page.waitForSelector("#notice:empty", { state: "attached" });
  await page.evaluate(() =>
    Promise.all(
      [...document.images]
        .filter((i) => i.loading !== "lazy" || i.getBoundingClientRect().top < innerHeight)
        .map((i) => i.decode()),
    ),
  );
  await page.screenshot({ path: join(process.argv[3], name + ".png") });
};
try {
  await page.goto(pathToFileURL(resolve(process.argv[2])).href);
  await page.waitForSelector(".guidePhoto");
  if (await page.locator("#treasures").count()) {
    // 在隔离浏览器里模拟 2.1 存档，验证新版不会改写旧记录。
    await page.evaluate(async () => {
      const old = structuredClone(cabinet);
      delete old.treasures;
      for (const m of old.items) {
        delete m.story;
        delete m.published;
      }
      old.name = "回退测试馆";
      await store("readwrite", old, "catalog-preview");
    });
    for (const width of [360, 390, 960, 1366]) {
      await page.setViewportSize({ width, height: width > 900 ? 920 : 844 });
      await snap("museum" + width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await click("preview");
    await snap("publicHome");
    await click("readStory", 3);
    await snap("publicStory");
    await click("close");
    await click("leave");
    await page.reload();
    await page.waitForSelector("#treasures button");
    assert.match(await page.innerText(".identity"), /回退测试馆/);
    await click("readStory", 3);
    await snap("story22");
    await click("pieceDetails");
    await page.locator("dialog [aria-label=返回故事]").click();
    await click("photoFocus", 0);
    await page.waitForSelector(".zoomShot");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".zoomShot").count(), 0);
    await click("editStory");
    await snap("edit22");
    for (let n = 1; n <= 2; n++) {
      const file = page.waitForEvent("filechooser");
      await click("attachShot");
      await (await file).setFiles(resolve("public/cabinet/samurai.webp"));
      await page.waitForSelector("#photoDraft div:nth-child(" + n + ") img");
    }
    await click("saveStory");
    await page.waitForSelector("#notice:empty", { state: "attached" });
    await click("preview");
    await click("readStory",3);
    assert.equal(await page.locator(".storyShot").count(),2);
    await click("close");
    await click("leave");
    await click("readStory",3);
    await click("editStory");
    await click("dropShot", 1);
    assert.equal(await page.locator("#photoDraft img").count(), 1);
    await page.fill("#memo", "仅掌柜可见TEST22");
    await page.uncheck("#publishStory");
    await click("saveStory");
    await page.waitForSelector("#notice:empty", { state: "attached" });
    await click("curate");
    await click("togglePick", 2);
    assert.equal(await page.locator("#picks [aria-pressed=true]").count(), 3);
    await click("togglePick", 0);
    await click("togglePick", 2);
    await click("savePicks");
    await page.waitForSelector("#notice:empty", { state: "attached" });
    await page.reload();
    await page.waitForSelector("#treasures button");
    assert.match(await page.innerText("#treasures"), /仅掌柜可见TEST22/);
    assert.equal(await page.evaluate(() => item(3).storyPhotos.length), 1);
    assert.deepEqual(await page.evaluate(() => cabinet.treasures), [3, 1, 2]);
    assert.equal(
      await page.evaluate(async () =>
        JSON.stringify(await store("readonly", undefined, "catalog-preview")).includes("TEST22"),
      ),
      false,
    );
    await click("preview");
    await snap("visitor22");
    assert.doesNotMatch(await page.innerText("#treasures"), /TEST22/);
    await click("readStory", 3);
    assert.doesNotMatch(await page.innerText("dialog"), /TEST22/);
    await page.locator("dialog [data-act=readStory]").click();
    assert.match(await page.innerText("dialog"), /橱窗/);
    await click("previousPiece");
    await page.locator("dialog [data-act=readStory]").click();
    await page.locator("dialog [data-act=readStory]").click();
    await click("seeCabinet");
    assert.equal(await page.evaluate(() => tab), 0);
    await click("leave");
  }
  for (const width of [1366, 960, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator("nav").evaluate((e) => e.scrollIntoView());
    await snap("shelf" + width);
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  await click("catalog");
  await page.fill("#kitQuery", "RG 自由高达");
  await snap("search21");
  await page.fill("#kitQuery", "4543112716255");
  assert.equal(await page.locator(".kitRow").count(), 1);
  await click("kitInfo");
  assert.match(await page.innerText("dialog"), /RG 自由高达/);
  assert.equal(await page.locator(".sources a").count(), 2);
  await snap("model21");
  await click("virtualKit");
  const progress = () => page.locator('[data-act="series"][data-id="2"] .progressText').innerText();
  assert.match(await progress(), /已拥有 0/);
  await click("series", 2);
  await click("search");
  await page.fill("#query", "4543112716255");
  assert.equal(await page.locator(".refModel").count(), 1);
  await click("kitPage");
  await click("planKit");
  await page.fill("#budget", "328.25");
  await page.check("#pre");
  await page.selectOption("#rank", "1");
  await click("savePlan");
  assert.match(await page.innerText("dialog"), /328.25/);
  await snap("plans21");
  await click("close");
  await click("cancelSearch");
  await click("sets");
  await click("share");
  const wait = page.waitForEvent("download");
  await click("export");
  const dest = join(tmp, "viewer.html");
  await (await wait).saveAs(dest);
  const guest = await browser.newPage();
  monitor(guest);
  await guest.goto(pathToFileURL(dest).href);
  await guest.waitForSelector(".guidePhoto");
  assert.equal((await guest.content()).includes("仅掌柜可见TEST22"), false);
  assert.equal(await guest.evaluate(() => Boolean(item(3).storyPhotos)), false);
  assert.equal(await guest.locator("[data-act=curate],[data-act=editStory]").count(), 0);
  assert.equal(await guest.locator("#snapshot").evaluate((el) => "plans" in JSON.parse(el.textContent)), false);
  assert.equal(await guest.locator('[data-act="wishes"],[data-act="catalog"]').count(), 0);
  await guest.locator('[data-act="series"][data-id="2"]').click();
  await guest.locator(".refModel").first().click();
  assert.equal(await guest.locator('[data-act="takeKit"],[data-act="planKit"]').count(), 0);
  await guest.close();
  await page.reload();
  await click("wishes");
  await click("planInfo");
  await click("arrive");
  assert.match(await progress(), /已拥有 1/);
  await click("wishes");
  assert.equal(await page.locator("[data-act=planInfo]").count(), 0);
  await click("close");
  await click("series", 2);
  await click("showSlots", 1);
  await click("kitPage");
  await click("takeKit");
  await page.fill("#boxes", "3");
  await click("saveBoxes");
  await click("showSlots", 0);
  await page.locator("nav").evaluate((e) => e.scrollIntoView());
  await snap("guide21");
  await click("sets");
  assert.match(await progress(), /已拥有 1/);
  await click("allGuides");
  await page.fill("#kitQuery", "女神装置");
  await page.locator(".guideChoice").filter({ hasText: "寿屋" }).first().locator("button").click();
  await click("close");
  await page.reload();
  await page.waitForSelector(".guidePhoto");
  assert.match(await page.innerText(".albums"), /女神装置/);
  await click("tab", 0);
  assert.match(await page.locator(".card").first().innerText(), /3 盒/);
  assert.deepEqual(errors, []);
  console.log("资料库搜索、条码、订阅、多盒去重、虚拟收藏、到货、预算及访客隔离通过");
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
