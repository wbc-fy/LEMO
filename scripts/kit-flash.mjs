import { liveGallery } from "./lib/live-gallery.mjs";
// 仅显式授权运行。限于已核对的公开图，按批次累计预算，进程意外终止也不返还在途额度。
import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  rmdirSync,
} from "node:fs";
import { join, delimiter } from "node:path";
import { makerDigest } from "../src/lib/makerRelease.ts";
import { hash } from "./lib/kit-palette.mjs";
import {
  version,
  thumbnail,
  recognize,
  charge,
  reserve,
} from "./lib/flash-kit.mjs";
const dir = process.env.LEMO_SYNC_DIR || ".model-sync",
  root = join(dir, "public-covers");
const dirs = (process.env.LEMO_KIT_OBJECTS || "")
  .split(delimiter)
  .filter(Boolean);
const token = process.env.LEMO_AI_API_KEY;
const limit = Number(process.env.LEMO_FLASH_LIMIT_MICRO_USD);
const batch = Number(process.env.LEMO_FLASH_BATCH || 5);
const jobs = Number(process.env.LEMO_FLASH_JOBS || 4);
const sample = process.argv.slice(2);
if (
  !dirs.length ||
  !token ||
  !Number.isSafeInteger(limit) ||
  limit <= 0 ||
  !Number.isInteger(jobs) ||
  jobs < 1 ||
  jobs > 16 ||
  !Number.isInteger(batch) ||
  batch < 1 ||
  batch > 8 ||
  (!sample.length && process.env.LEMO_FLASH_FULL !== "approved")
)
  throw Error("未配置图库、试样或批量授权及额度");
function load(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT" && fallback) return fallback;
    throw e;
  }
}
function save(path, data) {
  writeFileSync(path + ".tmp", JSON.stringify(data), { mode: 0o600 });
  renameSync(path + ".tmp", path);
}
function verified(file, digest) {
  const raw = readFileSync(join(root, file));
  if (hash(raw) !== digest) throw Error("清单校验失败");
  return JSON.parse(raw.toString());
}
const base = readFileSync(
  new URL("../src/lib/publicKitCovers.ts", import.meta.url),
  "utf8",
).match(/coverDigest = "([a-f0-9]{64})"/)?.[1];
const catalog = {
  ...liveGallery(root),
  ...verified("makers-" + makerDigest + ".json", makerDigest),
  ...verified("catalog-gallery.json", base),
};
const plan = load(join(dir, "knowledge-plan.json"));
const lock = join(dir, "kit-flash.lock"),
  meter = join(dir, "kit-flash-meter.json"),
  file = join(root, "flash-v2.json");
mkdirSync(lock);
try {
  const bill = load(meter, {
    spent: 0,
    requests: 0,
    success: 0,
    input: 0,
    output: 0,
  });
  if (!Number.isSafeInteger(bill.spent) || bill.spent < 0)
    throw Error("账本异常");
  const old = load(file, { version, rows: {} });
  if (old.version !== version) throw Error("版本不符");
  const work = [];
  for (const k of plan.rows) {
    const item = catalog[k.id];
    if (
      !item ||
      !k.pictures ||
      k.priority === 0 ||
      item.brand !== k.brand ||
      (sample.length && !sample.includes(k.id))
    )
      continue;
    for (const name of [item.file, ...(item.gallery || [])]) {
      if (!name.startsWith(k.id + "-")) throw Error("图片档案错配");
      if (!old.rows[name]) work.push(name);
    }
  }
  // 同款视角分散，降低跨图复制标签。
  const byKit = new Map();
  for (const file of work) {
    const id = file.slice(0, 15);
    const files = byKit.get(id) || [];
    files.push(file);
    byKit.set(id, files);
  }
  work.length = 0;
  for (let i = 0; i < 9; i++)
    for (const files of byKit.values()) if (files[i]) work.push(files[i]);
  const retried = new Set();
  let cursor = 0,
    halt = false,
    errors = 0,
    missing = 0;
  console.log("待分析", work.length, "预算已占用", bill.spent);
  async function worker() {
    while (!halt && cursor < work.length) {
      const names = [];
      while (
        cursor < work.length &&
        names.length < (retried.has(work[cursor]) ? 1 : batch) &&
        (!names.length || !retried.has(work[cursor])) &&
        !names.some((n) => n.slice(0, 15) === work[cursor].slice(0, 15))
      )
        names.push(work[cursor++]);
      const loaded = await Promise.all(
        names.map((f) => thumbnail(f, dirs).catch(() => null)),
      );
      const images = [];
      for (let i = loaded.length - 1; i >= 0; i--) {
        if (!loaded[i]) {
          names.splice(i, 1);
          missing++;
        } else images.unshift(loaded[i]);
      }
      if (!names.length) continue;
      const max = reserve(names.length);
      if (halt || bill.spent + max > limit) {
        halt = true;
        break;
      }
      bill.spent += max;
      bill.requests++;
      save(meter, bill);
      try {
        const result = await recognize(images, token);
        const { views, input, output, model } = result;
        const cost = charge(input, output);
        bill.spent += cost - max;
        bill.success++;
        bill.input += input;
        bill.output += output;
        if (cost > max) halt = true;
        for (const [i, name] of names.entries())
          old.rows[name] = { tags: views[i], model, time: Date.now() };
        save(meter, bill);
        if (sample.length) console.log(names, views, input, output);
        if (bill.success % 25 === 0) {
          save(file, old);
          console.log("已分析", Object.keys(old.rows).length, bill.spent);
        }
      } catch (e) {
        console.warn(
          /^(数量不符|结构错误|Flash |用量异常)/.test(e.message)
            ? e.message
            : "视觉请求失败",
        );
        if (["数量不符", "结构错误"].includes(e.message) && names.length > 1) {
          for (const name of names) {
            retried.add(name);
            work.push(name);
          }
          continue;
        }
        if (++errors >= 3 || /Flash 4|用量异常/.test(e.message)) halt = true;
      }
    }
  }
  const results = await Promise.allSettled(
    Array.from({ length: jobs }, worker),
  );
  save(file, old);
  console.log(Object.keys(old.rows).length, bill);
  if (missing) console.warn("缺失或未通过校验的图片", missing);
  if (halt || errors || missing || results.some((r) => r.status === "rejected"))
    process.exitCode = 1;
} finally {
  rmdirSync(lock);
}
