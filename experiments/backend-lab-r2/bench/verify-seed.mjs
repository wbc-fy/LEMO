/**
 * A4 种子核对：MySQL 与 PocketBase 的规模、状态/分类/广告分布、点赞一致性与 ID 映射。
 * 输出可直接入档的 JSON（不打印凭据）。
 *
 * 用法：node bench/verify-seed.mjs [--out ../results/round-.../seed-verification.json]
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const out = resolve(labDir, args.out ?? "results/seed-verification.json");
const pb = args.pb ?? "http://127.0.0.1:18190";
const compose = resolve(labDir, "compose.yaml");

const mysql = (sql) =>
  execFileSync("docker", [
    "compose", "-f", compose, "exec", "-T", "mysql",
    "mysql", "-N", "-B", "-ulab", "-plab", "lemo_lab", "-e", sql,
  ]).toString().trim();
const rows = (sql) => mysql(sql).split("\n").filter(Boolean).map((l) => l.split("\t"));

const auth = await fetch(`${pb}/api/collections/_superusers/auth-with-password`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identity: "lab@lemo.local", password: "labadmin12345" }),
});
if (!auth.ok) throw new Error(`PB 超管登录失败 ${auth.status}`);
const token = (await auth.json()).token;
const count = async (filter) => {
  const qs = new URLSearchParams({ perPage: "1", filter });
  const res = await fetch(`${pb}/api/collections/posts/records?${qs}`, { headers: { authorization: token } });
  if (!res.ok) throw new Error(`PB count ${filter} → ${res.status}`);
  return (await res.json()).totalItems;
};

const result = {
  generatedAt: new Date().toISOString(),
  mysql: {},
  pocketbase: {},
  checks: {},
};

result.mysql.counts = Object.fromEntries(
  rows("SELECT 'users',COUNT(*) FROM lab_users UNION ALL SELECT 'posts',COUNT(*) FROM lab_posts UNION ALL SELECT 'likes',COUNT(*) FROM lab_likes")
);
result.mysql.status = Object.fromEntries(rows("SELECT status,COUNT(*) FROM lab_posts GROUP BY status"));
result.mysql.category = Object.fromEntries(rows("SELECT category,COUNT(*) FROM lab_posts GROUP BY category"));
result.mysql.ads = Object.fromEntries(rows("SELECT is_ad,COUNT(*) FROM lab_posts GROUP BY is_ad"));
result.mysql.pinned = rows("SELECT COUNT(*) FROM lab_posts WHERE pinned=1")[0][0];
result.mysql.likesSum = rows("SELECT SUM(likes) FROM lab_posts")[0][0];
result.mysql.likesMismatch = rows(
  "SELECT COUNT(*) FROM lab_posts p WHERE p.likes <> (SELECT COUNT(*) FROM lab_likes l WHERE l.post_id=p.id)"
)[0][0];
result.mysql.idPattern = rows(
  "SELECT COUNT(*) FROM lab_posts WHERE legacy_id REGEXP '^p[0-9]{14}$'"
)[0][0];
result.mysql.sampleIds = rows("SELECT id,legacy_id FROM lab_posts ORDER BY id LIMIT 3").map(([id, legacy]) => ({ id: Number(id), legacyId: legacy }));

const statuses = ["published", "removed", "draft", "pending"];
result.pocketbase.status = {};
for (const s of statuses) result.pocketbase.status[s] = await count(`status="${s}"`);
result.pocketbase.ads = {
  "isAd=true": await count('isAd=true'),
  "isAd!=true": await count("isAd!=true"),
};
result.pocketbase.pinned = await count("pinned=true");
result.pocketbase.sample = (await (await fetch(
  `${pb}/api/collections/posts/records?${new URLSearchParams({ perPage: "3", sort: "id" })}`,
  { headers: { authorization: token } }
)).json()).items.map((r) => ({ id: r.id, legacyId: r.legacyId }));

result.checks.expected = { users: 10000, posts: 100000, likes: 300000, published: 97000, pinned: 20 };
result.checks.mysqlOk =
  result.mysql.counts.users === "10000" &&
  result.mysql.counts.posts === "100000" &&
  result.mysql.counts.likes === "300000" &&
  result.mysql.status.published === "97000" &&
  Number(result.mysql.pinned) === 20 &&
  result.mysql.likesMismatch === "0" &&
  result.mysql.idPattern === "100000";
result.checks.pbOk =
  result.pocketbase.status.published === 97000 &&
  result.pocketbase.pinned === 20 &&
  result.pocketbase.ads["isAd=true"] === 0;

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ out, checks: result.checks, mysql: result.mysql.counts, pb: result.pocketbase.status }, null, 2));
if (!result.checks.mysqlOk || !result.checks.pbOk) process.exitCode = 1;

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
