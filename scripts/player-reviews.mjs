import { origin, candidates, parsePocchi } from "./lib/pocchi.mjs";
import {
  mkdir,
  rename,
  readFile,
  writeFile,
  stat,
  rmdir,
} from "node:fs/promises";
import { resolve } from "node:path";
import {
  reader,
  threads,
  video,
  parseVideo,
  reviewPriority,
  extract,
} from "./lib/player-reviews.mjs";
const root = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
const file = resolve(root, "reviews.json");
const day = 86400000;
const seeds = [
  "BV1o3411f7DZ",
  "BV1a5d2BRECP",
  "BV1QDa26iEZC",
  "BV1sR3c6yEX9",
  "BV1AvonBuEUy",
  "BV1QH3oz9EPs",
  "BV1Rc3XzQESW",
  "BV1SH4y1h71V",
  "BV1m44y1Y7hf",
  "BV1co4y1i7Vt",
  "BV11C4y1D76Y",
  "BV1xG4y1c733",
  "BV1eGCUY3EHg",
  "BV1cX4y1372M",
  "BV1u9kLY3E12",
  "BV1sL411p7oG",
];
const now = Date.now();
await mkdir(root, { recursive: true });
const lock = file + ".lock";
if (
  await stat(lock).then(
    (s) => now - s.mtimeMs > 3600000,
    () => false,
  )
)
  await rmdir(lock);
await mkdir(lock);
try {
  const old = await readFile(file, "utf8").then(JSON.parse, (e) => {
    if (e.code === "ENOENT") return {};
    throw e;
  });
  const rows = new Map(
    (old.rows || [])
      .filter((r) => now - r.time < day * 7 && !r.imported)
      .map((r) => [r.url, r]),
  );
  const checked = old.checked || {};
  const plan = await readFile(
    resolve(root, "knowledge-plan.json"),
    "utf8",
  ).then(JSON.parse, (e) => {
    if (e.code === "ENOENT") return {};
    throw e;
  });
  const wanted = reviewPriority(plan.rows || []);
  const queue = new Set(
    [...seeds, ...(old.queue || [])].filter((id) => /^BV\w{10}$/.test(id)),
  );
  const priority = new Set(old.priority || []);
  let errors = 0;
  async function run(host, fn) {
    if (now - (checked[host] || 0) < 6 * 3600000) return;
    checked[host] = now;
    try {
      await fn(await reader("https://" + host));
    } catch (e) {
      errors++;
      console.warn(host, e.message);
    }
  }
  await Promise.all([
    plan.rows?.length &&
      run(new URL(origin).host, async (read) => {
        const work = new Map();
        for (const page of ["universal-century", "another-gundam"]) {
          const list = candidates(
            await read(origin + "/mokuji-" + page + "/"),
            plan.rows || [],
          );
          for (const { url, kit } of list) work.set(url, kit);
        }
        const pending = [...work]
          .filter(
            ([url, kit]) =>
              !checked[url] ||
              (kit.changed && rows.get(url)?.edition !== kit.id) ||
              now - checked[url] > 3 * day,
          )
          .sort(
            ([a, x], [b, y]) =>
              Number(y.changed) - Number(x.changed) ||
              (checked[a] || 0) - (checked[b] || 0),
          );
        for (const [url, kit] of pending.slice(0, 64)) {
          if (Date.now() - now > 480000) break;
          const row = parsePocchi(url, await read(url), kit);
          checked[url] = now;
          if (row) rows.set(url, row);
          else rows.delete(url);
        }
      }),
    run("tieba.baidu.com", async (read) => {
      for (const name of [
        "模型",
        "高达模型",
        "机娘",
        "高达",
        "手办",
        "变形金刚",
        "兵人",
        "军模",
        "拼装模型",
        "模玩",
      ]) {
        const list = await read(
          "https://tieba.baidu.com/f/good?cid=6&ie=utf-8&kw=" +
            encodeURIComponent(name),
        );
        if (!list.includes("threadlist_title")) {
          console.warn("未识别精品列表", name);
          continue;
        }
        for (const row of threads(list)) rows.set(row.url, row);
      }
    }),
    run("www.bilibili.com", async (read) => {
      const pending = [...queue].filter(
        (id) => now - (checked[id] || 0) > 3 * day,
      );
      // 每轮既复查旧来源也沿公开关联视频发现新内容。
      const work = [
        ...pending
          .filter((id) => checked[id] && rows.has(video(id)))
          .slice(0, 6),
        ...pending
          .filter((id) => !checked[id] && priority.has(id))
          .slice(0, 18),
        ...pending
          .filter((id) => !checked[id] && !priority.has(id))
          .slice(0, 6),
        ...pending.filter((id) => !checked[id]),
        ...pending.filter((id) => checked[id]),
      ];
      for (const id of [...new Set(work)].slice(0, 32)) {
        const url = video(id);

        const {
          row,
          next,
          priority: featured,
        } = parseVideo(url, await read(url), wanted);
        checked[id] = now;
        if (row) rows.set(url, row);
        else rows.delete(url);
        for (const n of [...featured, ...next])
          if (queue.size < 3000 && !checked[n]) queue.add(n);
        for (const n of featured) if (queue.has(n)) priority.add(n);
      }
    }),
  ]);
  // 仅由运维提供已授权公开摘要，撤回文件即撤除该批来源。
  if (process.env.LEMO_PUBLIC_REVIEWS) {
    const path = process.env.LEMO_PUBLIC_REVIEWS;
    if ((await stat(path)).size > 4000000) throw Error("授权文件过大");
    for (const line of (await readFile(path, "utf8"))
      .split(/\r?\n/)
      .filter(Boolean)) {
      const { url, title, summary, time } = JSON.parse(line);
      if (
        typeof url !== "string" ||
        typeof title !== "string" ||
        typeof summary !== "string" ||
        !Number.isSafeInteger(time) ||
        now - time > 7 * day ||
        time > now
      )
        continue;
      const row = extract(url, title, summary, time);
      if (row && !rows.has(url)) rows.set(url, { ...row, imported: true });
    }
  }
  for (const id of queue)
    if (checked[id] && !seeds.includes(id) && !rows.has(video(id))) {
      queue.delete(id);
      if (now - checked[id] > 30 * day) delete checked[id];
    }
  for (const id of Object.keys(checked))
    if (now - checked[id] > 30 * day) delete checked[id];
  const data = {
    checked,
    priority: [...priority].filter((id) => queue.has(id) && !checked[id]),
    queue: [...queue].sort(
      (a, b) => Number(priority.has(b)) - Number(priority.has(a)),
    ),
    rows: [...rows.values()].sort((a, b) => b.time - a.time).slice(0, 4000),
  };
  await writeFile(file + ".tmp", JSON.stringify(data), { mode: 0o600 });
  await rename(file + ".tmp", file);
  console.log("玩家评价", {
    sources: data.rows.length,
    queue: queue.size,
    errors,
  });
  if (errors) process.exitCode = 1;
} finally {
  await rmdir(lock);
}
