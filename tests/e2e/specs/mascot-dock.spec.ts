import { expect, test } from "../support/fixtures";
import { loginAs } from "../support/helpers";
import { state } from "../support/state";

test("小乐默认探身，拖动展开，换边后刷新仍贴边", async ({page})=>{
  await page.setViewportSize({width:390,height:820});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  const root = page.locator(".lm-mascot");
  const pet = root.locator(".lm-mascot__pet");
  await expect(root).toHaveAttribute("data-edge","right");
  await expect(root).toHaveCSS("width","88px");
  async function drag(x:number) {
    const box = (await pet.boundingBox())!;
    await page.mouse.move(box.x + box.width/2,box.y + box.height/2);
    await page.mouse.down();
    await page.mouse.move(x,320,{steps:5});
    await page.mouse.up();
    await expect(root.locator(".lm-mascot__bubble")).toHaveCount(0);
  }
  const initial = await root.boundingBox();
  await page.goto("/kits");
  await expect(root).toBeVisible();
  expect(await root.boundingBox()).toEqual(initial);
  await drag(195);
  await expect(root).not.toHaveAttribute("data-edge",/left|right/);
  // 首个 pointermove 已移除贴边标志，须等松手坐标提交再取下一次拖动的起点。
  await expect.poll(async()=> (await root.boundingBox())?.y).toBeCloseTo(276,0);
  await expect(pet).toBeInViewport({ratio:1});
  const saved = await page.evaluate(() => localStorage.getItem("lemo.mascot.pos"));
  const placed = await root.boundingBox();
  await page.goto("/me/settings");
  await expect(root).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await root.boundingBox()).toEqual(placed);
  await page.setViewportSize({ width: 390, height: 340 });
  await expect.poll(async () => (await root.boundingBox())?.y).toBeLessThan(276);
  expect(await page.evaluate(() => localStorage.getItem("lemo.mascot.pos"))).toBe(saved);
  await page.setViewportSize({ width: 390, height: 820 });
  await expect.poll(() => root.boundingBox()).toEqual(placed);
  await page.goto("/");
  await expect(root).toBeVisible();
  await drag(5);
  await expect(root).toHaveAttribute("data-edge","left");
  await page.reload();
  await expect(root).toHaveAttribute("data-edge","left");
  await pet.click();
  await expect(root.locator(".lm-mascot__bubble")).toBeInViewport({ratio:1});
  await drag(385);
  await expect(root).toHaveAttribute("data-edge","right");
  await page.setViewportSize({width:1280,height:820});
  await expect(root).toHaveCSS("width","112px");
  await expect.poll(async()=> (await root.boundingBox())?.x).toBe(1168);
});

for (const width of [390, 1280]) {
  test(`小乐跟随进入对话页，收起后跨页保持并可从设置唤回（${width}）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const pet = page.locator(".lm-mascot__pet");
    await page.goto("/login");
    await expect(pet).toBeVisible();
    await loginAs(page, state.accounts.alice);
    // 隔离环境默认关闭 AI 服务，仅启用输入框，不发起模型请求。
    await page.route("**/api/agent/state", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), enabled: true } });
    });
    for (const path of ["/kits", "/kits/gallerykit00001", "/search", "/publish"]) {
      await page.goto(path);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(pet).toBeInViewport();
      await pet.click({ trial: true });
    }
    const saved = { x: width === 390 ? 150 : 740, y: 660 };
    await page.evaluate(pos => localStorage.setItem("lemo.mascot.pos", JSON.stringify(pos)), saved);
    let release!: () => void;
    const reply = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/agent/chat", async route => {
      await reply;
      await route.fulfill({
        contentType: "text/event-stream",
        body: 'event: text_delta\ndata: {"text":"(・・"}\n\nevent: text_delta\ndata: {"text":"?)"}\n\nevent: done\ndata: {}\n\n',
      });
    });
    await page.goto("/agent");
    const field = page.locator(".lm-agentcomposer__input");
    await expect(field).toBeVisible();
    await expect(pet).toBeInViewport();
    const gap = () => page.evaluate(() => {
      const input = document.querySelector(".lm-agentcomposer")!.getBoundingClientRect();
      return input.top - document.querySelector(".lm-mascot")!.getBoundingClientRect().bottom;
    });
    await expect.poll(gap).toBeGreaterThanOrEqual(7);
    const initial = (await pet.boundingBox())!;
    await field.fill("一\n二\n三\n四\n五\n六");
    await expect.poll(async () => (await pet.boundingBox())!.y).toBeLessThan(initial.y);
    await expect.poll(gap).toBeGreaterThanOrEqual(7);
    await field.fill("测试");
    await expect.poll(async () => (await pet.boundingBox())!.y).toBeCloseTo(initial.y, 0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("lemo.mascot.pos")!))).toEqual(saved);
    const face = pet.locator(".lm-mascot__img");
    try {
      await page.locator(".lm-agentcomposer__send").click();
      await expect(face).toHaveAttribute("data-mood", "thinking");
    } finally {
      release();
    }
    await expect(face).toHaveAttribute("data-mood", "puzzled");
    await expect(page.locator(".lm-agentstate__img").first()).toHaveAttribute("src", "/mascot/puzzled.webp");
    await pet.click();
    await expect(page.locator(".lm-mascot__bubble")).toBeVisible();
    await expect(page.locator(".lm-mascot__bubblebtn--primary")).toHaveCount(0);
    await page.goto("/about");
    await pet.click();
    await page.getByRole("button", { name: "收起小乐", exact: true }).click();
    await expect(pet).toHaveCount(0);
    await expect(page.getByRole("button", { name: "唤回小乐" })).toBeVisible();
    await page.goto("/agent");
    await expect(page.getByRole("button", { name: "唤回桌宠" })).toBeVisible();
    // 后续页面恢复真实的隔离环境状态，等模拟对话页的请求全部结束。
    await page.unrouteAll({ behavior: "wait" });
    await page.goto("/me/settings");
    const toggle = page.getByRole("switch", { name: /小乐悬浮入口/ });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(pet).toHaveCount(0);
    await toggle.click();
    await expect(pet).toBeVisible();
    await pet.click({ trial: true });
    await expect.poll(() => pet.evaluate(el => {
      const r = el.getBoundingClientRect();
      return Math.min(innerWidth, r.right) - Math.max(0, r.left);
    })).toBeGreaterThanOrEqual(44);
    await page.goto("/about");
    await expect(pet).toBeVisible();
  });
}

test("偏好无法保存时，仍能当场收起和唤回小乐", async ({ page }) => {
  await page.addInitScript(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "lemo.mascot.enabled") throw new DOMException("Blocked", "SecurityError");
      save.call(this, key, value);
    };
  });
  await page.goto("/about");
  const pet = page.locator(".lm-mascot__pet");
  await pet.click();
  await page.getByRole("button", { name: "收起小乐", exact: true }).click();
  await expect(pet).toHaveCount(0);
  await page.getByRole("button", { name: /唤回小乐/ }).click();
  await expect(pet).toBeVisible();
});

test("小乐连点每组随机保持四至十次，停顿后重新开始", async ({ page }) => {
  await page.clock.install();
  await page.goto("/about");
  const pet = page.locator(".lm-mascot__pet");
  await expect(pet).toBeVisible();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 5000));
  const mood = page.locator(".lm-mascot__img");
  const line = page.locator(".lm-mascot__bubbletext");
  let previous = "";
  for (const count of [4, 10, 7]) {
    await page.evaluate(value => { Math.random = () => value; }, (count - 4 + 0.5) / 7);
    await pet.press("Enter");
    const pose = await mood.getAttribute("data-mood");
    const text = await line.innerText();
    expect(pose).not.toBe(previous);
    previous = pose!;
    // 组内改变随机值，确认不会重新抽取次数。
    await page.evaluate(() => { Math.random = () => 0; });
    for (let i = 1; i < count; i++) {
      await page.clock.fastForward(100);
      await pet.press("Enter");
      await expect(mood).toHaveAttribute("data-mood", previous);
      await expect(line).toHaveText(text);
    }
  }
  await page.clock.fastForward(100);
  await pet.press("Enter");
  const start = await mood.getAttribute("data-mood");
  expect(start).not.toBe(previous);
  await page.clock.fastForward(601);
  await pet.press("Enter");
  await expect(mood).not.toHaveAttribute("data-mood", start!);
});

test("小乐连点保留每次爱心起点，分批回收", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await page.goto("/about");
  const pet = page.locator(".lm-mascot__pet");
  await expect(pet).toBeVisible();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 5000));
  const box = (await pet.boundingBox())!;
  const batches = pet.locator(".lm-mascot__hearts");
  await page.mouse.click(box.x + 12, box.y + 28);
  const first = await batches.first().elementHandle();
  await page.clock.fastForward(300);
  await page.mouse.click(box.x + 36, box.y + 44);
  await expect(batches).toHaveCount(2);
  expect(await first.evaluate(el => el.isConnected)).toBe(true);
  expect(await batches.evaluateAll(els => els.map(el => (el as HTMLElement).style.top))).toEqual(["28px", "44px"]);
  await page.clock.fastForward(1150);
  await expect(batches).toHaveCount(1);
  expect(await first.evaluate(el => el.isConnected)).toBe(false);
  await page.clock.fastForward(300);
  await expect(batches).toHaveCount(0);
});
