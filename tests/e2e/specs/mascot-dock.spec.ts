import { expect, test } from "../support/fixtures";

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
  await drag(195);
  await expect(root).not.toHaveAttribute("data-edge",/left|right/);
  // 首个 pointermove 已移除贴边标志，须等松手坐标提交再取下一次拖动的起点。
  await expect.poll(async()=> (await root.boundingBox())?.y).toBeCloseTo(276,0);
  await expect(pet).toBeInViewport({ratio:1});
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
