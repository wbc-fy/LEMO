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
  const q = page.locator("#batchQuery");
  const pick = page.locator("#batchGrid button[data-id]");
  const heading = page.locator(".collectionHeading");
  const shelf = async () => page.locator("nav").evaluate((n) => n.scrollIntoView());
  await click("add");
  await click("bulkAdd");
  await page.selectOption("#facets [data-facet=brand]", "万代");
  await page.selectOption("#facets [data-facet=grade]", "RG");
  await q.fill("4543112716255");
  assert.equal(await pick.count(), 1);
  await pick.first().click();
  await q.fill("强袭自由");
  await pick.first().click();
  await q.fill("");
  for (const width of [1366, 960, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth + 1,
      ),
    );
    await snap("bulk" + width);
  }
  await click("applyBatch");
  assert.equal(await pick.count(), 2);
  await snap("review23");
  await click("batchBack");
  await click("applyBatch");
  await click("applyBatch");
  assert.equal(await page.evaluate(() => cabinet.items.filter((m) => m.kitId && !m.virtual).length), 2);
  await click("add");
  await click("bulkAdd");
  await q.fill("4543112716255");
  assert.ok(await pick.first().isDisabled());
  await click("close");
  await click("tab", 2);
  await click("series", 2);
  await shelf();
  assert.match(await heading.innerText(), /2 \/ 44/);
  await click("byRelease");
  await snap("atlas23");
  await click("byRelease");
  await click("byRelease");
  await click("editGoal");
  await click("clearBatch");
  assert.ok(await page.locator("[data-act=applyBatch]").isDisabled());
  for (let i = 0; i < 6; i++) await pick.nth(i).click();
  await snap("goal23");
  await click("applyBatch");
  await shelf();
  assert.match(await heading.innerText(), /2 \/ 6/);
  await click("showSlots", 2);
  assert.equal(await page.locator(".refModel").count(), 4);
  await page.evaluate(() => {
    cabinet.plans[atlas[2].slots[2]] = { rank: 1, pre: true, budget: 528 };
  });
  await click("wishGaps");
  assert.equal(await pick.count(), 3);
  await snap("gaps23");
  await click("applyBatch");
  assert.deepEqual(await page.evaluate(() => cabinet.plans[atlas[2].slots[2]]), {
    rank: 1,
    pre: true,
    budget: 528,
  });
  await click("showSlots", 3);
  assert.equal(await page.locator(".refModel").count(), 4);
  await shelf();
  await snap("custom23");
  await click("share");
  const pendingDownload = page.waitForEvent("download");
  await click("export");
  const preview = join(tmp, "guest23.html");
  await (await pendingDownload).saveAs(preview);
  const visitor = await browser.newPage();
  monitor(visitor);
  await visitor.goto(pathToFileURL(preview).href);
  await visitor.waitForSelector(".guidePhoto");
  // 页面初始化会补齐空对象，直接验证只读文件里序列化的原始记录。
  assert.equal(
    await visitor.locator("#snapshot").evaluate((el) => {
      const raw = JSON.parse(el.textContent);
      return "goals" in raw || "plans" in raw;
    }),
    false,
  );
  assert.equal(
    await visitor.evaluate(() => Object.keys(cabinet.goals).length + Object.keys(cabinet.plans).length),
    0,
  );
  await visitor.close();
  await click("close");
  await click("fillGuide");
  await click("pickPage");
  await snap("guided23");
  await click("applyBatch");
  await click("applyBatch");
  await shelf();
  assert.match(await heading.innerText(), /目标已完成/);
  await snap("done23");
  assert.equal(await page.evaluate(() => Object.keys(cabinet.plans).length), 0);
  await click("sets");
  await page.reload();
  await page.waitForSelector(".guidePhoto");
  await click("series", 2);
  assert.match(await heading.innerText(), /6 \/ 6/);
  await click("preview");
  assert.equal(await page.locator("[data-act=editGoal]").count(), 0);
  assert.match(await heading.innerText(), /6 \/ 44/);
  await click("leave");
  assert.match(await heading.innerText(), /6 \/ 6/);
  await click("editGoal");
  await click("allGoal");
  await click("applyBatch");
  assert.match(await heading.innerText(), /6 \/ 44/);
  assert.deepEqual(errors, []);
  console.log(
    "跨筛选选择、清单返回、同款去重、四种宽度、自选进度、缺款心愿、系列补齐、访客隔离和恢复全系列通过",
  );
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
