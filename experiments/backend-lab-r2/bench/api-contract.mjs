/**
 * Java API 契约与边界测试（PocketBase 无对应接口，仅测实验组）：
 *   1) 非法参数 400：limit 越界/非数字、未知 sort/category、坏 cursor、跨 sort 复用 cursor
 *   2) 缺失身份/未知帖子：401 / 404
 *   3) 并列排序键的游标翻页：不重不漏、id 稳定降序（tie-posts.jsonl 10 条）
 *
 * 用法：node bench/api-contract.mjs [--base http://127.0.0.1:18185]
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const base = args.base ?? "http://127.0.0.1:18185";
const ties = (await readFile(`${labDir}fixtures/out/tie-posts.jsonl`, "utf8"))
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));

const checks = [];
let failed = 0;

async function expectStatus(name, path, status, init) {
  const res = await fetch(`${base}${path}`, init);
  const ok = res.status === status;
  checks.push({ name, want: status, got: res.status, ok });
  if (!ok) failed++;
}

// 1) 参数校验
await expectStatus("limit=0", "/lab/v1/forum/posts?limit=0", 400);
await expectStatus("limit=51", "/lab/v1/forum/posts?limit=51", 400);
await expectStatus("limit=abc", "/lab/v1/forum/posts?limit=abc", 400);
await expectStatus("sort=bogus", "/lab/v1/forum/posts?sort=bogus", 400);
await expectStatus("category=bogus", "/lab/v1/forum/posts?category=bogus", 400);
await expectStatus("cursor=garbage", "/lab/v1/forum/posts?cursor=not-base64", 400);

// 2) 首页 cursor 跨 sort 复用 -> 400
const first = await (await fetch(`${base}/lab/v1/forum/posts?limit=20&sort=lastReply`)).json();
const cursor = first.nextCursor;
if (!cursor) throw new Error("首页没有 nextCursor，数据量不足");
await expectStatus("cursor 跨 sort", `/lab/v1/forum/posts?limit=20&sort=newest&cursor=${encodeURIComponent(cursor)}`, 400);
await expectStatus("cursor 跨 category", `/lab/v1/forum/posts?limit=20&category=${encodeURIComponent("机娘")}&cursor=${encodeURIComponent(cursor)}`, 400);

// 3) 身份 / 帖子
await expectStatus("like 缺 X-Lab-User", `/lab/v1/forum/posts/${ties[0].legacyId}/like`, 401, {
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ liked: true }),
});
await expectStatus("like 未知帖", "/lab/v1/forum/posts/p99999999999999/like", 404, {
  method: "PUT",
  headers: { "content-type": "application/json", "X-Lab-User": "1" },
  body: JSON.stringify({ liked: true }),
});
await expectStatus("like 非布尔", `/lab/v1/forum/posts/${ties[0].legacyId}/like`, 400, {
  method: "PUT",
  headers: { "content-type": "application/json", "X-Lab-User": "1" },
  body: JSON.stringify({ liked: "yes" }),
});

// 4) 并列键翻页：从 tie 时间点之前起翻，limit=3 逐页读完
const tieTime = ties[0].lastReplyTime;
const pinned = ties[0].pinned ? 1 : 0;
const tieIds = new Set(ties.map((t) => t.legacyId));
const crafted = Buffer.from(
  JSON.stringify({ v: 1, s: "lastReply", c: "", p: pinned, k1: tieTime, k2: 0, id: 1000000000 })
).toString("base64url");

let cur = crafted;
const seen = [];
const pageSizes = [];
for (let i = 0; i < 6; i++) {
  const url = `${base}/lab/v1/forum/posts?limit=3&sort=lastReply&cursor=${encodeURIComponent(cur)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`tie page ${i + 1} → ${res.status} ${await res.text()}`);
  const body = await res.json();
  pageSizes.push(body.items.length);
  for (const it of body.items) seen.push({ id: it.id, time: it.lastReplyTime });
  cur = body.nextCursor;
  if (!cur) break;
}
const tieSeen = seen.filter((x) => tieIds.has(x.id));
const dup = tieSeen.length - new Set(tieSeen.map((x) => x.id)).size;
const allTimesEqual = tieSeen.every((x) => x.time === tieTime);
const idDesc = tieSeen.every((x, i) => i === 0 || tieSeen[i - 1].id > x.id);
checks.push({
  name: "tie 翻页覆盖",
  want: `${ties.length} 条无重复`,
  got: `seen=${tieSeen.length} dup=${dup} timesEqual=${allTimesEqual} idDesc=${idDesc} pageSizes=${pageSizes.join("/")}`,
  ok: tieSeen.length === ties.length && dup === 0 && allTimesEqual && idDesc,
});
if (!checks.at(-1).ok) failed++;

console.log(JSON.stringify({ base, checks, failed }, null, 2));
if (failed) {
  console.error(`[contract] FAILED ${failed} check(s)`);
  process.exitCode = 1;
} else {
  console.log("[contract] ALL PASS");
}

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
