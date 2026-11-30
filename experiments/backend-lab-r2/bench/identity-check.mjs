/**
 * A5 身份正反例：健康检查、匿名列表、点赞 header 的缺失/非数字/不存在用户，
 * 并核对是否发生关系写入（修前/修后各跑一次，输出可直接对比）。
 *
 * 用法：node bench/identity-check.mjs --out results/round-.../a5-identity-<pre|post>.json
 */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const out = resolve(labDir, args.out ?? "results/identity-check.json");
const java = args.java ?? "http://127.0.0.1:18185";
const pb = args.pb ?? "http://127.0.0.1:18190";
const compose = resolve(labDir, "compose.yaml");
const mysql = (sql) =>
  execFileSync("docker", [
    "compose", "-f", compose, "exec", "-T", "mysql",
    "mysql", "-N", "-B", "-ulab", "-plab", "lemo_lab", "-e", sql,
  ]).toString().trim();

const post = (await readFile(`${labDir}fixtures/out/posts.jsonl`, "utf8"))
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .find((p) => p.status === "published" && !p.pinned);

const result = { generatedAt: new Date().toISOString(), post: post.legacyId, checks: [] };
const push = (name, status, relation, expected) => {
  result.checks.push({ name, status, relation, expected, ok: expected.includes(status) && (name === "missing-header" || name === "non-numeric" ? relation === 0 : true) });
};

const healthJava = await fetch(`${java}/lab/v1/health`);
const healthPb = await fetch(`${pb}/api/health`);
const listJava = await fetch(`${java}/lab/v1/forum/posts?limit=20`);
const listPb = await fetch(`${pb}/api/collections/posts/records?${new URLSearchParams({ perPage: "20", filter: 'status="published" && isAd!=true' })}`);
result.health = { java: healthJava.status, pb: healthPb.status };
result.anonymousList = {
  java: { status: listJava.status, items: (await listJava.json()).items?.length },
  pb: { status: listPb.status, items: (await listPb.json()).items?.length },
};

const relations = (userId) => Number(mysql(`SELECT COUNT(*) FROM lab_likes WHERE user_id=${userId} AND post_id=${post.id}`));
const totalRelations = () => Number(mysql(`SELECT COUNT(*) FROM lab_likes WHERE post_id=${post.id}`));
const likeCount = () => Number(mysql(`SELECT likes FROM lab_posts WHERE id=${post.id}`));

const request = (headers) =>
  fetch(`${java}/lab/v1/forum/posts/${post.legacyId}/like`, {
    method: "PUT",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ liked: true }),
  });

const before = likeCount();
const baseRelations = totalRelations();

const valid = await request({ "X-Lab-User": "1" });
result.checks.push({ name: "valid", status: valid.status, relation: relations(1), ok: valid.status === 200 && relations(1) === 1 });
// 清理合法用例，后续每个拒绝用例都要求零写入
let cleaned = 0;
if (relations(1)) {
  mysql(`DELETE FROM lab_likes WHERE post_id=${post.id} AND user_id=1`);
  mysql(`UPDATE lab_posts SET likes=GREATEST(likes-1,0) WHERE id=${post.id}`);
  cleaned++;
}

for (const [name, headers, expected] of [
  ["missing-header", {}, [401]],
  ["non-numeric", { "X-Lab-User": "abc" }, [400]],
  ["nonexistent", { "X-Lab-User": "999999" }, [404]],
]) {
  const relBefore = totalRelations();
  const res = await request(headers);
  const relAfter = totalRelations();
  result.checks.push({
    name,
    status: res.status,
    relationDelta: relAfter - relBefore,
    ok: expected.includes(res.status) && relAfter === relBefore,
  });
}

result.before = before;
result.after = likeCount();
result.relation999999 = relations(999999);
result.ghostWroteRelation = result.relation999999 > 0;
result.cleaned = { removed: cleaned, afterClean: likeCount() };

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (result.checks.some((c) => !c.ok) || result.ghostWroteRelation) process.exitCode = 1;

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
