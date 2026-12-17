import { reader } from "./lib/player-reviews.mjs";
import { parseDetail, signature } from "./lib/kit-detail.mjs";
import { resolve } from "node:path";
import {
  readFile,
  writeFile,
  rename,
  mkdir,
  stat,
  rmdir,
} from "node:fs/promises";
const root = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
const file = resolve(root, "kit-detail.json");
const origin = "https://kotobukiya-us.com";
const base = new URL(process.env.LEMO_PB_SERVER_URL);
if (
  base.protocol !== "https:" &&
  !["127.0.0.1", "localhost"].includes(base.hostname)
)
  throw Error("仅允许 HTTPS 或本地公开目录");
const params = new URLSearchParams({
  filter: 'brand="寿屋" && sourceUrl ~ "https://kotobukiya-us.com/products/"',
  sort: "id",
  fields: "id,name,brand,productNo,sourceUrl,updated,scale",
  perPage: "1000",
});
const kits = [];
for (let page = 1; page <= 50; page++) {
  params.set("page", String(page));
  const r = await fetch(
    base.origin + "/api/collections/kits/records?" + params,
    { redirect: "error", signal: AbortSignal.timeout(15000) },
  );
  if (!r.ok) throw Error("读取公开档案失败");
  const data = await r.json();
  kits.push(...data.items);
  if (kits.length === data.totalItems) break;
  if (!data.items.length || page === 50) throw Error("目录不完整");
}
await mkdir(root, { recursive: true });
const lock = file + ".lock";
if (
  await stat(lock).then(
    (s) => Date.now() - s.mtimeMs > 3600000,
    () => false,
  )
)
  await rmdir(lock);
await mkdir(lock);
try {
  const json = async (p) =>
    readFile(p, "utf8").then(JSON.parse, (e) => {
      if (e.code === "ENOENT") return {};
      throw e;
    });
  const old = await json(file),
    next = {},
    queue = [];
  const { makerDigest } = await import("../src/lib/makerRelease.ts");
  const gallery = {
    ...(await json(
      resolve(root, "public-covers/makers-" + makerDigest + ".json"),
    )),
    ...(await json(resolve(".model-sync/public-covers/catalog-gallery.json"))),
  };
  for (const k of kits) {
    if (
      !/^[a-z0-9]{15}$/.test(k.id) ||
      !/^https:\/\/kotobukiya-us\.com\/products\/\d{8,16}$/.test(k.sourceUrl) ||
      k.brand !== "寿屋"
    )
      continue;
    const v = old[k.id];
    if (v?.key === signature(k)) {
      next[k.id] = v;
      if (Date.now() - v.time < 6 * 86400000) continue;
    }
    queue.push(k);
  }
  const plan = await json(resolve(root, "knowledge-plan.json"));
  const priorities = new Map((plan.rows || []).map((r) => [r.id, r.priority]));
  const rank = (k) =>
    (priorities.get(k.id) ?? 1) * 20 +
    Object.keys(gallery[k.id]?.info || {}).length;
  queue.sort(
    (a, b) =>
      (next[a.id]?.time || 0) - (next[b.id]?.time || 0) || rank(a) - rank(b),
  );
  async function publish() {
    await writeFile(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
    await rename(file + ".tmp", file);
  }
  const limit = process.argv.includes("--backfill") ? 170 : 40;
  if (queue.length) {
    const read = await reader(origin);
    let count = 0;
    for (const k of queue.slice(0, limit)) {
      let html;
      try {
        html = await read(k.sourceUrl);
      } catch (error) {
        // 不跟随跳转。本轮停止该站，保留已完成进度，失效单品延后复查，避免长期堵住后续型号。
        if (
          /^访问受限 (30[12378]|404|410)$/.test(error.message) &&
          !next[k.id]?.issue
        ) {
          next[k.id] = {
            key: signature(k),
            time: Date.now(),
            issue: "标题或链接待核",
          };
        }
        await publish();
        throw error;
      }
      next[k.id] = {
        key: signature(k),
        time: Date.now(),
        ...parseDetail(k, html),
      };
      if (++count % 10 === 0) {
        await publish();
        console.log("已核对", count);
      }
    }
  }
  await publish();
  const rows = Object.values(next);
  console.log({
    catalog: kits.length,
    pending: Math.max(0, queue.length - limit),
    usable: rows.filter((x) => x.info).length,
    review: rows.filter((x) => x.issue).length,
  });
} finally {
  await rmdir(lock);
}
