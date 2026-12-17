/** 从网站的 M1.5 矢量原稿生成全部尺寸。运行 npm --prefix mobile run assets。 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import sharp from "sharp";

const root = fileURLToPath(new URL("../../", import.meta.url));
const res = "mobile/android/app/src/main/res";
const source = await readFile(resolve(root, "public/brand/lemo-m15.svg"), "utf8");
const background = /<rect id="background"[^>]*fill="(#[\da-f]{6})"\s*\/>/i;
const pink = source.match(background)?.[1];
if (!pink) throw Error("M1.5 缺少背景色");
const colors = await readFile(resolve(root, res, "values/colors.xml"), "utf8");
if (!colors.includes('name="ic_launcher_background">' + pink + "<")) {
  throw Error("请同步 Android 自适应图标背景色");
}

async function save(name, data) {
  const path = resolve(root, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

// 圆形蒙版与系统安全区只缩放整体图形，字母和流道等比缩放。
function render(size, { scale = 1, shape = "square" } = {}) {
  const rect = shape === "foreground" ? "" : shape === "round"
    ? `<circle cx="130" cy="130" r="130" fill="${pink}"/>`
    : `<rect width="260" height="260" rx="${shape === "rounded" ? 52 : 0}" fill="${pink}"/>`;
  const offset = 130 * (1 - scale);
  const svg = source.replace(background, rect + `<g transform="translate(${offset} ${offset}) scale(${scale})">`)
    .replace("</svg>", "</g></svg>");
  return sharp(Buffer.from(svg), { density: 576 }).resize(size).png().toBuffer();
}

// ICO 的一个目录项指向内嵌的 32px PNG，现代浏览器优先使用 SVG。
const small = await render(32);
const header = Buffer.from([0,0,1,0,1,0,32,32,0,0,1,0,32,0,0,0,0,0,22,0,0,0]);
header.writeUInt32LE(small.length, 14);
await save("public/favicon.ico", Buffer.concat([header, small]));
await save("public/apple-touch-icon.png", await render(180));
await save("mobile/www/lemo-m15.svg", source);

const icon = await render(1024);
await save("mobile/assets/icon-only.png", await sharp(icon).removeAlpha().png().toBuffer());
await save("mobile/assets/icon-background.png", await sharp({
  create: { width: 1024, height: 1024, channels: 3, background: pink },
}).png().toBuffer());
const foreground = { shape: "foreground", scale: 0.56 };
await save("mobile/assets/icon-foreground.png", await render(1024, foreground));
const splash = await render(512, { shape: "rounded" });
await save("mobile/assets/splash-logo.png", splash);
await save("mobile/assets/splash.png", await sharp({
  create: { width: 2732, height: 2732, channels: 3, background: "#FAFAFA" },
}).composite([{ input: splash }]).png().toBuffer());
await save(res + "/drawable-nodpi/splash_logo.png", splash);
// Android 系统启动屏还会裁切一次，给四角预留空间。
await save(res + "/drawable-nodpi/splash_system.png", await sharp({
  create: { width: 1152, height: 1152, channels: 4, background: "#00000000" },
}).composite([{ input: splash }]).png().toBuffer());

for (const [density, dp] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const base = res + "/mipmap-" + density + "/ic_launcher";
  await save(base + ".png", await render(48 * dp, { shape: "rounded" }));
  await save(base + "_round.png", await render(48 * dp, { shape: "round", scale: 0.86 }));
  await save(base + "_foreground.png", await render(108 * dp, foreground));
}
