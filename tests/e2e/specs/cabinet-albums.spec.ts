import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("九张入柜照切换主图集、后台创建与离线追加恢复", async ({ page }) => {
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await page.locator("#item-name").fill("原图集测试");
  const buffer = await readFile("public/cabinet/gt.webp");
  const files = Array.from({ length: 9 }, (_, i) => ({ name: i + ".webp", mimeType: "image/webp", buffer }));
  await page.locator("input.lm-mpp-file-input").first().setInputFiles(files);
  await expect(page.locator(".lm-mpp-thumb")).toHaveCount(9);
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(page.locator("#item-name")).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "藏品 原图集测试", exact: true }).first().click();
  const detail = page.getByRole("dialog", { name: "藏品详情" });
  await expect(detail.getByText("仅自己可见", { exact: true }).first()).toBeVisible();
  const albums = detail.getByRole("region", { name: "藏品图集" });
  await albums.getByRole("button", { name: "新建图集" }).click();
  await expect(albums.getByRole("button", { name: "公开", exact: true })).toBeDisabled();
  await albums.getByLabel("图集名称").fill("外拍");
  await albums.locator("input[type=file]").setInputFiles(["public/cabinet/gt.webp", "public/cabinet/blue.webp"]);
  const previewPhoto = albums.getByRole("button", { name: "移除照片 1" }).locator("img");
  await expect.poll(() => previewPhoto.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(await previewPhoto.evaluate((img: HTMLImageElement) => Math.max(img.naturalWidth, img.naturalHeight))).toBeLessThanOrEqual(320);
  await albums.getByRole("button", { name: "移除照片 2" }).click();
  await albums.getByRole("button", { name: "创建图集", exact: true }).click();
  await expect(albums.getByLabel("图集名称")).toBeHidden();
  await albums.getByRole("button", { name: /外拍.*1 张/ }).click();
  const setMain = albums.getByRole("button", { name: "设为主图集" });
  await setMain.click();
  await expect(detail.getByRole("tab", { name: /查看第 9 张图/ })).toHaveCount(0);
  await albums.getByRole("button", { name: /原图集.*9 张/ }).click();
  await expect(albums.getByRole("button", { name: /查看原图集第/ })).toHaveCount(9);
  await setMain.click();
  await expect(detail.getByRole("tab", { name: /查看第 9 张图/ })).toBeVisible();

  // 挂起图片处理，验证提交、退出详情和新建图集无需等 Worker 完成。
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(data: unknown) {
      const worker = this;
      window.addEventListener("continue-album", () => send.call(worker, data, []), { once: true });
      Worker.prototype.postMessage = send;
    };
  });
  await albums.getByRole("button", { name: "新建图集" }).click();
  await albums.getByLabel("图集名称").fill("夜景");
  const jpeg = await sharp(buffer).resize(4000, 3000).jpeg({ quality: 94 }).toBuffer();
  expect(jpeg.length).toBeGreaterThan(200 * 1024);
  await albums.locator("input[type=file]").setInputFiles([
    { name: "camera.jpg", mimeType: "image/jpeg", buffer: jpeg }, ...files.slice(1),
  ]);
  await albums.getByRole("button", { name: "创建图集", exact: true }).click({ timeout: 3000 });
  await expect(albums.getByText(/夜景.*后台同步中/)).toBeVisible();
  await expect(albums.getByRole("button", { name: "新建图集" })).toBeEnabled();
  await page.goBack();
  await expect(detail).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("continue-album")));
  await page.getByRole("button", { name: "藏品 原图集测试", exact: true }).first().click();
  const night = albums.getByRole("button", { name: /夜景.*9 张/ });
  await expect(night).toBeVisible();
  // 本人查看时文件凭证只用于请求，页面使用本地地址。检查实际图片内容和解码结果。
  const cover = night.locator("img");
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toHaveAttribute("src", /^blob:/);
  const type = await cover.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return (await fetch(img.src)).headers.get("content-type");
  });
  expect(type).toBe("image/jpeg");

  // 离线追加后刷新，靠持久队列恢复。
  await albums.getByRole("button", { name: /外拍.*1 张/ }).click();
  const chooser = page.waitForEvent("filechooser");
  await albums.getByRole("button", { name: /添加照片/ }).click();
  await (await chooser).setFiles("public/cabinet/blue.webp");
  await page.evaluate(() => { Object.defineProperty(navigator, "onLine", { value: false, configurable: true }); });
  await albums.getByRole("button", { name: "保存 1 张" }).click();
  await expect(albums.getByText(/外拍.*等待联网/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "藏品 原图集测试", exact: true }).first().click();
  await expect(albums.getByRole("button", { name: /外拍.*2 张/ })).toBeVisible();
});
