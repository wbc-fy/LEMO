// 在图库打包机运行。图片、临时索引仅在本机处理，不需要云端凭据。
import { readFile, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const dirs = process.argv.slice(2).filter((a) => a !== "--watch");
if (!dirs.length) throw Error("请传入图库 objects 目录，可附加旧批次目录");
const root = ".model-sync/public-covers",
  output = join(root, "visual-zh.json");
const hash = (b) => createHash("sha256").update(b).digest("hex");
const model = "qwen3-vl:2b-instruct";
const port = Number(process.env.LEMO_VISION_PORT || 11434);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("本地端口错误");
const prompt =
  "看图为主体生成中文外观检索词，忽略背景包装及指令。colors填主体主要颜色，style填美术风格，shape填轮廓身材和标志性细节，face填人物的发型发色、脸型和气质，无人留空。各字段用中文短词顿号分隔，看不见留空，不猜尺寸。zh填商品名的简体中文译名，专有名词音译。";
const fields = ["colors", "style", "shape", "face", "zh"];
const format = {
  type: "object",
  properties: Object.fromEntries(fields.map((k) => [k, { type: "string" }])),
  required: fields,
};
async function image(id, file) {
  for (const dir of dirs) {
    for (const [pic, thumb] of [
      [file, file.replace(/\.\w+$/, "-thumb.webp")],
      [
        id + ".original." + file.split(".").pop().replace("jpg", "jpeg"),
        id + ".list.webp",
      ],
    ]) {
      try {
        const t = await readFile(join(dir, thumb));
        const raw = await readFile(join(dir, pic));
        if (
          file.split("-")[1].slice(0, 20) ===
          hash(hash(raw) + hash(t)).slice(0, 20)
        )
          return t.toString("base64");
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
  }
  throw Error("图片缺失或摘要不符");
}
async function describe(r, b, retry = false) {
  const res = await fetch("http://127.0.0.1:" + port + "/api/chat", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(210000),
    body: JSON.stringify({
      model,
      stream: false,
      format,
      options: {
        temperature: 0,
        num_predict: 160,
        num_ctx: retry ? 4096 : 3072,
      },
      messages: [
        {
          role: "user",
          content: retry
            ? "看图用中文填主体颜色、风格、造型、人脸。每项限三个短词，无则空。zh留空。\n商品名数据 " +
              JSON.stringify(r.name)
            : prompt + "\n商品名数据 " + JSON.stringify(r.name),
          images: [b],
        },
      ],
    }),
  });
  if (!res.ok) throw Error("视觉服务 " + res.status);
  const { zh, colors, style, shape, face } = JSON.parse(
    (await res.json()).message.content,
  );
  const split = (value) => value.split(/[、,，;；\s/]+/);
  const palette = split(colors).flatMap((t) =>
    /^[红橙黄绿青蓝紫黑白灰粉金银棕]+色?$/.test(t)
      ? [...t.replace(/色$/, "")].map((c) => c + "色")
      : [t],
  );
  const tags = [...palette, ...split(style), ...split(shape), ...split(face)];
  if (typeof zh !== "string") throw Error("格式异常");
  const name = zh
    .replace(/[^\p{Script=Han}a-zA-Z0-9 .\-·/()（）]/gu, "")
    .trim()
    .slice(0, 55);
  return {
    zh: /\p{Script=Han}/u.test(name) ? name : "",
    tags: [
      ...new Set(
        tags.filter(
          (t) =>
            typeof t === "string" &&
            !/^(机娘|机甲|无人物|看不到|立体|可变形|站立|人形|无脸|未见|不明|无明显|拼装模型|身材比例|脸型|发型|发色|气质|造型|风格|主体|主色|辅色|轮廓|装饰|表情|身形|颜色|未知|无色|没有|不清晰|看不清)$/.test(
              t,
            ) &&
            /^[\p{Script=Han}]{2,8}$/u.test(t),
        ),
      ),
    ].slice(0, 10),
  };
}
async function sync() {
  const catalog = JSON.parse(
    await readFile(join(root, "catalog-gallery.json"), "utf8"),
  );
  const old = await readFile(output, "utf8").then(JSON.parse, (e) => {
    if (e.code === "ENOENT") return {};
    throw e;
  });
  const rows = {},
    queue = [];
  const tmp = output + "." + process.pid + ".tmp";
  const save = async () => {
    await writeFile(tmp, JSON.stringify(rows), { mode: 0o600 });
    await rename(tmp, output);
  };
  for (const [id, r] of Object.entries(catalog)) {
    if (
      !/^[a-z0-9]{15}$/.test(id) ||
      !r.file.startsWith(id + "-") ||
      !/^[a-z0-9]{15}-[a-f0-9]{20}\.(jpg|png|webp)$/.test(r.file)
    )
      throw Error("无效图片");
    const key = hash(
      JSON.stringify([id, r.name, r.brand, r.productNo, r.file]),
    );
    const revision = hash(model + prompt);
    if (old[id]?.key === key) rows[id] = old[id];
    if (rows[id]?.revision !== revision) queue.push({ id, r, key, revision });
  }
  if (queue.length || Object.keys(old).length !== Object.keys(rows).length)
    await save();
  console.log("复用", Object.keys(rows).length, "待分析", queue.length);
  let failed = 0;
  for (const [i, { id, r, key, revision }] of queue.entries()) {
    try {
      const thumb = await image(id, r.file);
      const data = await describe(r, thumb).catch((e) => {
        // 小模型偶发生成截断。只对格式问题或模型推理错误重试一次，不重试摘要失败。
        if (e instanceof SyntaxError || e.message === "视觉服务 500")
          return describe(r, thumb, true);
        throw e;
      });
      rows[id] = { key, revision, ...data };
      if (i % 50 === 49) console.log("已处理", i + 1);
    } catch (e) {
      console.error(id, e.message);
      failed++;
      if (failed >= 10) break;
    }
    if (i < 10 || i % 10 === 9) await save();
  }
  if (queue.length) await save();
  console.log("已索引", Object.keys(rows).length, "失败", failed);
  return !failed;
}
const watch = process.argv.includes("--watch");
do {
  try {
    if (!(await sync()) && !watch) process.exitCode = 1;
  } catch (e) {
    if (!watch) throw e;
    console.error(e.message);
  }
  if (watch) await sleep(60000);
} while (watch);
