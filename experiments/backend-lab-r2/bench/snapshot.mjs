/**
 * 论坛列表快照 / 对账工具（PB 与 Java 共用）
 *
 * 用法：
 *   node bench/snapshot.mjs --backend pb   --pages 20 --out results/pb-snapshot.json
 *   node bench/snapshot.mjs --backend java --pages 20 --out results/java-snapshot.json
 *   node bench/snapshot.mjs --compare results/pb-snapshot.json results/java-snapshot.json
 *
 * 口径（与 CONTRACT §3 一致）：
 *   - 匿名可见：published && !isAd
 *   - 排序：pinned DESC, k1 DESC, k2 DESC, id DESC
 *   - 只比较前 N 页、每页 20 条；时间毫秒唯一，因此正常数据可逐位对齐。
 * 输出：{ backend, params, generatedAt, pages: [{items:[...ids]}], ids: [...] }
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const args = parseArgs(process.argv.slice(2));

if (args.compare) {
  await compare(args.compare[0], args.compare[1]);
  process.exit(0);
}

const backend = required(args.backend, "--backend pb|java");
const pages = Number(args.pages ?? 20);
const limit = Number(args.limit ?? 20);
const sort = args.sort ?? "lastReply";
const category = args.category ?? "";
const out = required(args.out, "--out <文件>");
const base =
  args.base ??
  (backend === "pb" ? "http://127.0.0.1:18190" : "http://127.0.0.1:18185");

const pageIds = [];
const pageMeta = [];
const pageDurations = [];

if (backend === "pb") {
  const filter = [
    'status="published"',
    "isAd!=true",
    category ? `tags~'"${category}"'` : "",
  ]
    .filter(Boolean)
    .join(" && ");
  const sortMap = { lastReply: "-pinned,-lastReplyTime", newest: "-pinned,-time", hot: "-pinned,-repliesCount,-likes" };
  for (let p = 1; p <= pages; p++) {
    const qs = new URLSearchParams({
      page: String(p),
      perPage: String(limit),
      skipTotal: "1",
      filter,
      sort: sortMap[sort],
    });
    const t0 = performance.now();
    const res = await fetch(`${base}/api/collections/posts/records?${qs}`);
    pageDurations.push(performance.now() - t0);
    if (!res.ok) throw new Error(`PB list ${p} → ${res.status} ${await res.text()}`);
    const body = await res.json();
    const items = body.items.map((r) => r.legacyId);
    pageIds.push(items);
    pageMeta.push(body.items.map((r) => keyOf(r)));
    if (items.length < limit) break;
  }
} else {
  let cursor = "";
  for (let p = 1; p <= pages; p++) {
    const qs = new URLSearchParams({ sort, limit: String(limit) });
    if (category) qs.set("category", category);
    if (cursor) qs.set("cursor", cursor);
    const t0 = performance.now();
    const res = await fetch(`${base}/lab/v1/forum/posts?${qs}`);
    pageDurations.push(performance.now() - t0);
    if (!res.ok) throw new Error(`Java list ${p} → ${res.status} ${await res.text()}`);
    const body = await res.json();
    const items = body.items.map((r) => r.id);
    pageIds.push(items);
    pageMeta.push(body.items.map((r) => keyOf(r)));
    cursor = body.nextCursor ?? "";
    if (!cursor || items.length < limit) break;
  }
}

const ids = pageIds.flat();
const doc = {
  backend,
  params: { pages, limit, sort, category, base },
  generatedAt: new Date().toISOString(),
  pageCount: pageIds.length,
  pageItemCounts: pageIds.map((x) => x.length),
  duplicatesWithinPages: ids.length - new Set(ids).size,
  pages: pageIds,
  meta: pageMeta,
  ids,
  pageDurationsMs: pageDurations.map((x) => Math.round(x * 100) / 100),
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(doc, null, 2));
console.log(
  `[snapshot] ${backend} sort=${sort} category=${category || "all"} pages=${doc.pageCount} items=${ids.length} dups=${doc.duplicatesWithinPages} → ${out}`
);
if (doc.duplicatesWithinPages !== 0) process.exitCode = 1;

async function compare(pbPath, javaPath) {
  const pb = JSON.parse(await readFile(pbPath, "utf8"));
  const java = JSON.parse(await readFile(javaPath, "utf8"));
  const problems = [];
  let tieDifferences = 0;
  if (pb.params.sort !== java.params.sort || pb.params.category !== java.params.category || pb.params.limit !== java.params.limit) {
    problems.push(`参数不一致: ${JSON.stringify(pb.params)} vs ${JSON.stringify(java.params)}`);
  }
  const n = Math.min(pb.pages.length, java.pages.length);
  for (let i = 0; i < n; i++) {
    const a = pb.pages[i];
    const b = java.pages[i];
    const ma = pb.meta?.[i] ?? [];
    const mb = java.meta?.[i] ?? [];
    if (a.length !== b.length) {
      problems.push(`第 ${i + 1} 页条数 ${a.length} vs ${b.length}`);
      continue;
    }
    for (let j = 0; j < a.length; j++) {
      if (a[j] !== b[j]) {
        // 并列排序键相同 = 后端 tiebreak 差异（PB 无稳定 ID 兜底），不是分页错误
        if (ma[j] && mb[j] && sameKeys(ma[j], mb[j])) {
          tieDifferences++;
        } else {
          problems.push(`第 ${i + 1} 页第 ${j + 1} 条 ${a[j]} vs ${b[j]}`);
          break;
        }
      }
    }
  }
  if (pb.pages.length !== java.pages.length) {
    problems.push(`页数 ${pb.pages.length} vs ${java.pages.length}`);
  }
  const pbSet = new Set(pb.ids);
  const javaSet = new Set(java.ids);
  const onlyPb = [...pbSet].filter((x) => !javaSet.has(x));
  const onlyJava = [...javaSet].filter((x) => !pbSet.has(x));
  const sequenceEqual = JSON.stringify(pb.pages) === JSON.stringify(java.pages);
  const report = {
    pb: pbPath,
    java: javaPath,
    sort: pb.params.sort,
    category: pb.params.category,
    pagesCompared: n,
    identicalOrder: problems.length === 0,
    tieDifferences,
    orderDifferent: !sequenceEqual,
    tieOnly: !sequenceEqual && (onlyPb.length === 0 && onlyJava.length === 0) && tieDifferences > 0 && problems.length === 0,
    sameIdSet: onlyPb.length === 0 && onlyJava.length === 0,
    onlyPb: onlyPb.slice(0, 20),
    onlyJava: onlyJava.slice(0, 20),
    problems: problems.slice(0, 30),
  };
  console.log(JSON.stringify(report, null, 2));
  // 同一 ID 集合 + 仅并列顺序不同 + 无其它问题 = 通过（报告里写明并列差异）
  if (!report.sameIdSet || problems.length > 0) process.exitCode = 1;
}

function keyOf(r) {
  const p = r.pinned ? 1 : 0;
  if (sort === "hot") return { p, k1: Number(r.repliesCount ?? 0), k2: Number(r.likes ?? 0) };
  if (sort === "newest") return { p, k1: r.time, k2: 0 };
  return { p, k1: r.lastReplyTime, k2: 0 };
}

function sameKeys(a, b) {
  return a.p === b.p && String(a.k1) === String(b.k1) && String(a.k2) === String(b.k2);
}

function parseArgs(argv) {
  const res = { compare: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--compare") {
      res.compare = [argv[++i], argv[++i]];
    } else if (a.startsWith("--")) {
      res[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
    }
  }
  return res;
}

function required(v, name) {
  if (!v || v === true) {
    console.error(`缺少参数 ${name}`);
    process.exit(2);
  }
  return v;
}

