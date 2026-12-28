import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("模型图版权入口保留档案号，普通图库无平台水印，支持访客凭码查询", async ({ page }) => {
  const chunks: number[] = [];
  page.on("response", r => { if(r.url().includes("/_next/static/chunks/")) chunks.push(r.status()); });
  await page.goto("/kits/gallerykit00001");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(chunks).toContain(200);
  const complaint = page.getByRole("link",{name:"版权投诉",exact:true});
  await expect(page.locator(".lm-kit-mark")).toHaveCount(0);
  for (const width of [360,390,960,1280]) {
    await page.setViewportSize({width,height:800});
    await expect(complaint).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1)).toBe(true);
  }
  await page.setViewportSize({width:390,height:800});
  await page.getByRole("link",{name:"图片版权说明"}).click();
  await expect(page.locator("#kit-images")).toBeVisible();
  await page.goBack();
  await complaint.scrollIntoViewIfNeeded();
  const box = (await complaint.boundingBox())!;
  const point = {x:box.x+box.width/2,y:box.y+box.height/2};
  const cdp = await page.context().newCDPSession(page);
  const touch = (type:"touchStart"|"touchMove"|"touchEnd",touchPoints:(typeof point)[]) =>
    cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
  await touch("touchStart",[point]);
  await expect(complaint).toHaveAttribute("data-lm-pressed","");
  await page.waitForTimeout(520);
  await touch("touchMove",[{...point,x:point.x+85}]);
  await touch("touchEnd",[]);
  await expect(complaint).not.toHaveAttribute("data-lm-pressed","");
  await page.emulateMedia({reducedMotion:"reduce"});
  await touch("touchStart",[point]);
  await expect(complaint).toHaveCSS("scale","1");
  await touch("touchEnd",[]);
  await expect(page.getByLabel("作品编号")).toHaveValue("gallerykit00001");
  await expect(page.getByRole("button",{name:/作品类型，模型库图片/})).toBeVisible();
  await page.getByLabel(/权利人或代理人/).fill("测试权利人");
  await page.getByLabel("联系邮箱或电话").fill("test@example.invalid");
  await page.getByLabel(/原作名称/).fill("测试机甲第二张图");
  await page.getByLabel(/权属或代理依据/).fill("测试机甲的原图权属证明材料");
  await page.getByRole("checkbox",{name:/我保证身份/}).check();
  await page.getByRole("button",{name:"提交通知"}).click();
  await expect(page.getByLabel("私人回执码")).toHaveValue(/^[a-zA-Z0-9]{40}$/);
  await page.getByRole("button",{name:"查处理结果"}).click();
  await expect(page.getByText(/待核验 · 模型库图片/)).toBeVisible();
  await loginAs(page, state.accounts.tagReviewer);
  for (const restore of [false,true]) {
    await page.goto("/copyright");
    await page.getByRole("button",{name:"刷新版权处置队列"}).click();
    const row = page.locator("article").filter({hasText:"测试机甲第二张图"});
    await expect(row.getByRole("link",{name:"核对模型档案"})).toHaveAttribute("href","/kits/gallerykit00001");
    await row.getByLabel(/核验依据/).fill("核实测试机甲的图片出处及授权");
    await row.getByLabel(/转达双方/).fill("已经核实争议图片");
    await row.getByRole("button",{name:restore ? "已复核，恢复该型号图片" : "暂停该型号整组图片"}).click();
    await expect(page.getByText("已记录，请刷新列表查看最新状态。")).toBeVisible();
    await page.goto("/kits/gallerykit00001");
    await expect(page.getByRole("heading",{name:"图库测试机甲"}).first()).toBeVisible();
    await expect(page.getByRole("button",{name:"查看产品原图"})).toHaveCount(restore ? 1 : 0);
  }
});
