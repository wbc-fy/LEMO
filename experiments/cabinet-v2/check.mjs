// 先用 pack.mjs 生成单文件，再运行 node check.mjs 文件路径。只在隔离浏览器中测试。
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { pathToFileURL, fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const file = resolve(process.argv[2]);
const out = await mkdtemp(join(tmpdir(), "lemo-v2-"));
const browser = await chromium.launch();
const errors = [];
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
function monitor(p) {
  p.setDefaultTimeout(30000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
}
monitor(page);
const click = (act, suffix = "") =>
  page
    .locator('[data-act="' + act + '"]' + suffix)
    .first()
    .click();
const snap = async (name) => {
  if (process.argv[3]) await page.screenshot({ path: join(process.argv[3], name + ".png") });
};
const choose = async (name) => {
  const wait = page.waitForEvent("filechooser");
  await click("pick");
  await (
    await wait
  ).setFiles(fileURLToPath(new URL("../../public/cabinet/" + name + ".webp", import.meta.url)));
  await page.waitForFunction(
    () =>
      document.querySelector(".crop img")?.src.startsWith("data:image/webp;base64,") &&
      document.querySelector(".crop img").naturalWidth > 0,
  );
};
try {
  await page.goto(pathToFileURL(file).href);
  await page.waitForSelector("#hero .art");
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  for (const width of [360, 390, 960, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(210);
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
    await snap("home" + width);
    await page.locator("nav").evaluate((el) => el.scrollIntoView());
    await snap("albums" + width);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await click("tab", '[data-id="0"]');
  const heading = await page.innerText(".title");
  await click("filter");
  await snap("filter");
  await page.getByRole("button", { name: "机甲工坊", exact: true }).click();
  await page.getByRole("button", { name: "已完成", exact: true }).click();
  assert.match(await page.innerText("[data-act=applyFilters]"), /1 件/);
  await click("applyFilters");
  assert.equal(await page.locator(".card").count(), 1);
  await click("search");
  await page.fill("#query", "白昼");
  assert.equal(await page.locator(".card").count(), 0);
  await page.fill("#query", "苍蓝");
  assert.equal(await page.locator(".card").count(), 1);
  await click("cancelSearch");
  await click("removeFilter");
  await click("removeFilter");
  assert.equal(await page.locator(".card").count(), 8);
  await click("sort");
  await snap("sort");
  await click("chooseSort", '[data-id="2"]');
  assert.match(await page.locator(".card").first().innerText(), /599/);
  await click("preview");
  await click("sort");
  assert.equal(await page.locator("[data-act=chooseSort]").count(), 3);
  await click("close");
  await click("leave");
  await click("sort");
  await click("chooseSort", '[data-id="0"]');
  for (const n of [3, 1, 2]) {
    await click("density");
    assert.equal(
      await page.locator("#grid").evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length),
      n,
    );
  }
  assert.equal(await page.innerText(".title"), heading);
  await click("settings");
  await snap("settings");
  await page.fill("#name", "月光模型馆");
  await page.fill("#intro", "收藏喜欢的机甲与跑车。");
  await click("down");
  await click("save");
  await page.waitForSelector("#notice:not(:empty)");
  await page.reload();
  await click("tab", '[data-id="0"]');
  await page.waitForSelector(".title");
  assert.match(await page.innerText(".title"), /白昼/);
  assert.match(await page.innerText(".identity"), /月光模型馆/);
  await click("detail", '[data-id="1"]');
  await snap("detail");
  await click("crop");
  await page.locator("input[type=range]").fill("1.46");
  await snap("crop");
  await click("wide");
  assert.equal(await page.inputValue("input[type=range]"), "1");
  await click("mobile");
  assert.equal(await page.inputValue("input[type=range]"), "1.46");
  const cover = await page.locator('.card[data-id="1"] img').getAttribute("src");
  const old = await page.locator(".crop img").getAttribute("style");
  const box = await page.locator(".crop").boundingBox();
  await page.mouse.move(box.x + 90, box.y + 110);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 140);
  await page.mouse.up();
  assert.notEqual(await page.locator(".crop img").getAttribute("style"), old);
  await choose("blue");
  await page.waitForFunction((src) => document.querySelector(".crop img").src !== src, cover);
  const alt = await page.locator(".crop img").getAttribute("src");
  await click("apply");
  assert.equal((await page.locator('.card[data-id="1"] img').getAttribute("src")) === cover, true);
  assert.equal((await page.locator("#hero .art").getAttribute("src")) === alt, true);
  await click("view");
  await snap("viewer");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await click("detail", '[data-id="1"]');
  await click("pin");
  await click("share");
  await snap("share");
  const poster = page.waitForEvent("download");
  await click("poster");
  assert.ok((await poster).suggestedFilename().endsWith(".png"));
  const dl = page.waitForEvent("download");
  await click("export");
  const dest = join(out, "visitor.html");
  await (await dl).saveAs(dest);
  assert.ok(!(await readFile(dest, "utf8")).includes(alt));
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  monitor(guest);
  await guest.goto(pathToFileURL(dest).href);
  await guest.waitForSelector(".title");
  assert.equal(
    await guest
      .locator("#snapshot")
      .evaluate((el) => JSON.parse(el.textContent).items.some((m) => "price" in m)),
    false,
  );
  assert.match(await guest.innerText(".identity"), /月光模型馆/);
  assert.equal(await guest.locator('[data-act="settings"],[data-act="add"]').count(), 0);
  await guest.locator(".title").click();
  assert.equal(await guest.locator('[data-act="pin"]').count(), 0);
  await page.locator('dialog [data-act="preview"]').click();
  await snap("guest");
  await click("leave");
  await click("add");
  await page.fill("#name", "新机体");
  const newFile = page.waitForEvent("filechooser");
  await click("upload");
  await (await newFile).setFiles(fileURLToPath(new URL("../../public/cabinet/samurai.webp", import.meta.url)));
  await page.waitForSelector("#newPhoto[src]");
  await click("create");
  await click("detail", '[data-id="12"]');
  await click("pin");
  assert.match(await page.innerText(".title"), /新机体/);
  await click("settings");
  const first = await page.locator(".grip").first().boundingBox();
  await page.mouse.move(first.x + 12, first.y + 14);
  await page.mouse.down();
  await page.mouse.move(first.x + 12, first.y + 82, { steps: 10 });
  await page.mouse.up();
  await click("save");
  assert.doesNotMatch(await page.innerText(".title"), /新机体/);
  await click("tab", '[data-id="2"]');
  await click("set");
  assert.equal(await page.locator(".card").count(), 4);
  await click("sets");
  await click("sort");
  await page.getByText("最新创建", { exact: true }).last().waitFor();
  await click("close");
  await click("series", '[data-id="0"]');
  await page.waitForSelector(".unowned");
  assert.equal(await page.locator(".unowned").count(), 2);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.waitForSelector("#notice:empty", { state: "attached" });
  await snap("series");
  await click("missing", '[data-id="20"]');
  await snap("wish");
  await click("wish");
  await click("sets");
  await click("wishes");
  if (await page.locator('[data-act="demoWishes"]').count()) await click("demoWishes");
  assert.match(await page.innerText("dialog"), /轨道滑翔机/);
  await click("missing", '[data-id="20"]');
  await click("collect");
  await click("create");
  assert.match(await page.innerText(".progressText"), /83%/);
  await click("showSlots", '[data-id="2"]');
  assert.equal(await page.locator(".unowned").count(), 1);
  await click("albumShare");
  const posterFile = page.waitForEvent("download");
  await click("albumPoster");
  const saved = await posterFile;
  assert.match(saved.suggestedFilename(), /机甲前线.*png/);
  if (process.argv[3]) await saved.saveAs(join(process.argv[3], "album-poster.png"));
  await click("close");
  await click("sets");
  await click("wishes");
  assert.match(await page.innerText("dialog"), /还没有心愿/);
  await click("close");
  await click("newAlbum");
  await page.fill("#albumName", "我的旅行");
  await page.fill("#albumNote", "跨越山海");
  await click("selectItem", '[data-id="1"]');
  await click("selectItem", '[data-id="8"]');
  await page.locator("dialog").evaluate((el) => (el.scrollTop = 0));
  await snap("editor");
  await click("saveAlbum");
  assert.equal(await page.locator(".card").count(), 2);
  await click("editAlbum");
  await page.fill("#albumName", "我的旅行 · 新篇");
  await click("saveAlbum");
  await page.waitForSelector("#notice:not(:empty)");
  await page.reload();
  await page.waitForSelector(".albums");
  assert.match(await page.innerText(".albums"), /我的旅行 · 新篇/);
  assert.match(await page.locator('[data-act="series"][data-id="0"] .progressText').innerText(), /83%/);
  await click("set");
  await click("detail", '[data-id="1"]');
  await click("addToAlbum");
  await click("membership", '[data-id="0"]');
  assert.equal(await page.locator(".card").count(), 1);
  await click("sets");
  await click("series", '[data-id="0"]');
  await click("missing");
  await click("wish");
  await click("share");
  const outFile = page.waitForEvent("download");
  await click("export");
  const guestFile = join(out, "albums.html");
  await (await outFile).saveAs(guestFile);
  await guest.goto(pathToFileURL(guestFile).href);
  await guest.waitForSelector(".albums");
  assert.equal(await guest.locator('[data-act="wishes"],[data-act="newAlbum"]').count(), 0);
  assert.equal(
    await guest.locator("#snapshot").evaluate((el) => "wishes" in JSON.parse(el.textContent)),
    false,
  );
  assert.match(await guest.innerText(".albums"), /我的旅行 · 新篇/);
  await guest.locator('[data-act="series"][data-id="0"]').click();
  assert.match(await guest.innerText(".progressText"), /83%/);
  await guest.locator(".unowned").click();
  assert.equal(await guest.locator('[data-act="wish"],[data-act="collect"]').count(), 0);
  console.log("收藏集编辑、系列点亮、心愿单、读写隔离和进度海报通过");
  assert.deepEqual(errors, []);
  console.log("四种宽度、刷新、排序、分端构图、独立换图、全屏、只读导出、海报均通过");
} finally {
  await browser.close();
  await rm(out, { recursive: true, force: true });
}
