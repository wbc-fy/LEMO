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
  const input = async (id, val) => page.fill("#" + id, val);
  const photo = async (file) => {
    const wait = page.waitForEvent("filechooser");
    await click("workUpload");
    await (await wait).setFiles(resolve("public/cabinet/" + file + ".webp"));
    await page.waitForSelector(".workPhoto img");
  };
  await click("tab", 0);
  await click("detail", 3);
  await click("openArchive");
  await click("openCopy", 0);
  await click("editCopy");
  await input("workDate", "2026-10-01");
  await input("workChannel", "模型店自提");
  await input("workMemo", "第二次试色后再上保护漆");
  await input("workPrice", "268");
  await click("saveCopy");
  for (const [i, date, note, file] of [
    [0, "2026-10-03", "开盒，先检查外甲和关节。", "comet"],
    [1, "2026-10-06", "试喷第一层底漆。", ""],
    [2, "2026-10-11", "终于调出了想要的暗红色。", "comet"],
  ]) {
    await click("createEntry", i);
    await input("logDate", date);
    await input("logText", note);
    if (file) await photo(file);
    if (i === 2) {
      await page.check("#logPublic");
      await page.selectOption("#finishStage", "涂装完成");
    }
    await click("saveEntry");
  }
  assert.match(await page.innerText("dialog"), /历时 9 天/);
  await snap("log24");
  await page.locator("dialog").evaluate((d) => (d.scrollTop = d.scrollHeight));
  await snap("timeline24");
  await click("makeCompare");
  const download = page.waitForEvent("download");
  await click("saveCompare");
  assert.ok((await download).suggestedFilename().endsWith(".png"));
  await click("copyBack");
  await click("openArchive");
  await click("newBox");
  await input("workPrice", "249");
  await input("workDate", "2026-11-02");
  await snap("form24");
  await click("saveCopy");
  await click("createEntry", 0);
  await input("logDate", "2026-11-05");
  await click("saveEntry");
  await click("openArchive");
  await click("newBox");
  await input("workPrice", "239");
  await input("workDate", "2026-12-02");
  await click("saveCopy");
  await click("openArchive");
  for (const width of [360, 960, 1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await snap("archive" + width);
    assert.ok(await page.evaluate(() => dialog.scrollWidth <= dialog.clientWidth + 1));
  }
  assert.equal(await page.evaluate(() => item(3).price), 756);
  await page.reload();
  await page.waitForSelector(".guidePhoto");
  assert.equal(await page.evaluate(() => item(3).copies.length), 3);
  await click("tab", 0);
  await click("filter");
  await page.getByRole("button", { name: "堆积中", exact: true }).click();
  await click("applyFilters");
  await click("drawBuild");
  await page.selectOption("#brand", "机甲工坊");
  await snap("draw24");
  assert.equal(await page.evaluate(() => drawSession.current.i), 2);
  await click("skipBuild");
  await click("restoreBuild");
  await click("chooseBuild");
  await click("saveEntry");
  assert.equal(await page.evaluate(() => item(3).copies[2].logs.length), 1);
  await click("openArchive");
  await click("return");
  await click("close");
  await click("share");
  const out = page.waitForEvent("download");
  await click("export");
  const viewer = join(tmp, "v.html");
  await (await out).saveAs(viewer);
  const g = await browser.newPage();
  monitor(g);
  await g.goto(pathToFileURL(viewer).href);
  await g.waitForSelector(".guidePhoto");
  const shared = await g.locator("#snapshot").textContent();
  assert.doesNotMatch(shared, /模型店自提|第二次试色后再上保护漆|试喷第一层|开盒，先检查|"copies"/);
  assert.match(shared, /终于调出/);
  await g.locator(".heroFoot .title").click();
  assert.equal(await g.locator("[data-act=openArchive]").count(), 0);
  assert.match(await g.innerText("dialog"), /终于调出/);
  await g.close();
  assert.deepEqual(errors, []);
  console.log("逐盒价格、分盒状态、制作日志、对比海报、抽选排除、刷新与分享隔离通过");
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
