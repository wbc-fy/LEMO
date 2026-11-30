/**
 * 每轮压测前恢复：删除 Java 专用账号与 PB labload01..20 对热点帖的关系，
 * 重算 MySQL 计数，清 Redis 缓存，返回恢复后的状态。
 * 用法：node bench/reset-round.mjs [--post p00000000000001] [--out file.json]
 */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { JAVA_BENCH_USER_IDS } from "./lib/java-users.mjs";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const postLegacy = args.post ?? "p00000000000001";
const out = args.out ? resolve(labDir, args.out) : null;
const compose = resolve(labDir, "compose.yaml");
const mysql = (sql) =>
  execFileSync("docker", [
    "compose", "-f", compose, "exec", "-T", "mysql",
    "mysql", "-N", "-B", "-ulab", "-plab", "lemo_lab", "-e", sql,
  ]).toString().trim();

const postId = Number(mysql(`SELECT id FROM lab_posts WHERE legacy_id='${postLegacy}'`));
const before = Number(mysql(`SELECT likes FROM lab_posts WHERE id=${postId}`));
const relBefore = Number(mysql(`SELECT COUNT(*) FROM lab_likes WHERE post_id=${postId}`));

mysql(`DELETE FROM lab_likes WHERE post_id=${postId} AND user_id IN (${JAVA_BENCH_USER_IDS.join(",")})`);
mysql(`UPDATE lab_posts SET likes=(SELECT COUNT(*) FROM lab_likes l WHERE l.post_id=${postId}) WHERE id=${postId}`);

// PB：用超管 API 删除 labload01..20 对该帖的关系；hook 会同步计数
const auth = await fetch("http://127.0.0.1:18190/api/collections/_superusers/auth-with-password", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identity: "lab@lemo.local", password: "labadmin12345" }),
});
let pbDeleted = 0;
let pbOk = false;
if (auth.ok) {
  const token = (await auth.json()).token;
  const ids = [];
  for (let i = 1; i <= 20; i++) ids.push(`labload${String(i).padStart(2, "0")}`);
  for (const handle of ids) {
    const u = await fetch(
      `http://127.0.0.1:18190/api/collections/users/records?${new URLSearchParams({ filter: `handle="${handle}"`, perPage: "1" })}`,
      { headers: { authorization: token } }
    );
    if (!u.ok) continue;
    const userId = (await u.json()).items?.[0]?.id;
    if (!userId) continue;
    const f = `ownerId="${userId}" && kind="like" && postId="${postLegacy}"`;
    const list = await fetch(
      `http://127.0.0.1:18190/api/collections/user_interactions/records?${new URLSearchParams({ filter: f, perPage: "50" })}`,
      { headers: { authorization: token } }
    );
    if (!list.ok) continue;
    for (const row of (await list.json()).items ?? []) {
      const del = await fetch(`http://127.0.0.1:18190/api/collections/user_interactions/records/${row.id}`, {
        method: "DELETE",
        headers: { authorization: token },
      });
      if (del.ok) pbDeleted++;
    }
  }
  const post = await fetch(
    `http://127.0.0.1:18190/api/collections/posts/records?${new URLSearchParams({ filter: `legacyId="${postLegacy}"`, perPage: "1" })}`,
    { headers: { authorization: token } }
  );
  if (post.ok) {
    const row = (await post.json()).items?.[0];
    const count = await fetch(
      `http://127.0.0.1:18190/api/collections/user_interactions/records?${new URLSearchParams({ filter: `kind="like" && postId="${postLegacy}"`, perPage: "1" })}`,
      { headers: { authorization: token } }
    );
    if (row && count.ok) {
      const total = (await count.json()).totalItems;
      if (row.likes !== total) {
        const patch = await fetch(`http://127.0.0.1:18190/api/collections/posts/records/${row.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", authorization: token },
          body: JSON.stringify({ likes: total }),
        });
        pbOk = patch.ok;
      } else pbOk = true;
    }
  }
}

let cacheFlushed = false;
try {
  execFileSync("docker", ["exec", "lemo-backend-lab-r2-redis-1", "redis-cli", "FLUSHALL"]);
  cacheFlushed = true;
} catch {
  cacheFlushed = false;
}

const after = Number(mysql(`SELECT likes FROM lab_posts WHERE id=${postId}`));
const relAfter = Number(mysql(`SELECT COUNT(*) FROM lab_likes WHERE post_id=${postId}`));
const result = {
  generatedAt: new Date().toISOString(),
  post: postLegacy,
  mysql: { before, relBefore, after, relAfter },
  pb: { deleted: pbDeleted, likeCountSynced: pbOk },
  redisFlushed: cacheFlushed,
  ok: after === relAfter,
};
if (out) await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}

