/**
 * 点赞并发正确性套件（Java / PocketBase 两种后端）
 *
 * 用法：
 *   node bench/like-concurrency.mjs --backend java
 *   node bench/like-concurrency.mjs --backend pb
 *
 * 覆盖计划 §3：
 *   ① 同一用户 40 并发点赞 → 关系 1 条、计数 +1
 *   ② 同一用户 40 并发取消 → 关系 0 条、计数归位
 *   ③ 多用户并发点赞 → 计数 +N = 关系 N
 *   ④ 相反请求交错 → 最终计数 = 基线 + 最终关系数（0/1），不为负
 *   ⑤ 客户端超时后重试 → 只 +1
 * 同时记录「发出的 HTTP 请求数」与「成功操作数」——接口数量差不能当吞吐收益。
 *
 * 身份口径：Java 用 users.id（数字，header X-Lab-User）；PB 用 labload01..04 的 PB 用户 id
 * 与各自 token（PB 的 deleteRule 是 ownerId=本人，不能拿一个 token 替别人删）。
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { JAVA_BENCH_USER_IDS } from "./lib/java-users.mjs";

const args = parseArgs(process.argv.slice(2));
const backend = args.backend ?? "java";
const base = args.base ?? (backend === "pb" ? "http://127.0.0.1:18190" : "http://127.0.0.1:18185");
const out = args.out ?? `results/like-concurrency-${backend}.json`;
const concurrency = Number(args.concurrency ?? 40);
const injectOnce = args["inject-once"] === true;
const serverErrors = [];
const labDir = fileURLToPath(new URL("../", import.meta.url));

const posts = await jsonl(`${labDir}fixtures/out/posts.jsonl`);
const users = await jsonl(`${labDir}fixtures/out/users.jsonl`);

const post = posts.find((p) => p.status === "published" && !p.pinned && p.likes > 0) ?? posts[0];
const results = {
  backend,
  base,
  post: { legacyId: post.legacyId, id: post.id },
  concurrency,
  steps: [],
};

const api = backend === "pb" ? await pbAdapter() : javaAdapter();
const identities = api.identities;
if (identities.length < 4) throw new Error("至少需要 4 个测试身份");

const initialCount = await api.count();
results.initialCount = initialCount;
for (const id of identities) await api.ensureUnliked(id);

/* ① 同一用户 40 并发点赞 */
let before = await api.count();
let req = await runConcurrent(concurrency, () => api.like(identities[0], true));
let after = await api.count();
let relations = await api.relations(identities[0]);
push("concurrent-like", before, after, relations, req);
expect("concurrent-like", after - before === 1 && relations === 1, `+${after - before}/${relations}`);

/* ② 同一用户 40 并发取消 */
before = after;
req = await runConcurrent(concurrency, () => api.like(identities[0], false));
after = await api.count();
relations = await api.relations(identities[0]);
push("concurrent-unlike", before, after, relations, req);
expect("concurrent-unlike", after - before === -1 && relations === 0, `${after - before}/${relations}`);

/* ③ 多用户并发点赞 */
before = after;
req = await runConcurrent(concurrency, (i) => api.like(identities[i % identities.length], true));
after = await api.count();
relations = (await Promise.all(identities.map((id) => api.relations(id)))).reduce((a, b) => a + b, 0);
push("multi-user-like", before, after, relations, req);
expect(
  "multi-user-like",
  after - before === identities.length && relations === identities.length,
  `+${after - before}/relations=${relations}`
);

/* ④ 相反请求交错（20 赞 + 20 取消，同一用户） */
if (injectOnce && backend === "java") {
  const inj = await fetch(`${base}/lab/v1/admin/inject-error`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Lab-Admin": "lab" },
    body: JSON.stringify({ count: 1, status: 500 }),
  });
  if (!inj.ok) throw new Error(`inject-error ${inj.status}`);
}
const mixedUser = identities[1];
for (const id of [mixedUser]) await api.ensureUnliked(id);
before = await api.count();
req = await runConcurrent(concurrency, (i) => api.like(mixedUser, i % 2 === 0));
after = await api.count();
relations = await api.relations(mixedUser);
push("mixed", before, after, relations, req);
expect("mixed", after === before + relations && relations <= 1 && after >= 0, `after=${after} before=${before} rel=${relations}`);

/* ⑤ 超时重试：1ms 超时请求（多数失败但可能服务端已生效）+ 3 次重试 → 只 +1 */
const retryUser = identities[2];
await api.ensureUnliked(retryUser);
before = await api.count();
await Promise.allSettled([api.like(retryUser, true, 1)]);
await runConcurrent(3, () => api.like(retryUser, true));
after = await api.count();
relations = await api.relations(retryUser);
results.steps.push({ name: "timeout-retry", before, after, delta: after - before, relations, httpRequests: 4, note: "1ms 超时请求 + 3 次重试" });
expect("timeout-retry", after - before === 1 && relations === 1, `+${after - before}/${relations}`);

/* 清理：取消测试用户留下的赞 */
for (const id of identities) await api.ensureUnliked(id);
results.finalCount = await api.count();
results.cleaned = results.finalCount === initialCount;
results.generatedAt = new Date().toISOString();

await mkdir(dirname(`${labDir}${out}`), { recursive: true });
await writeFile(`${labDir}${out}`, JSON.stringify(results, null, 2));
const relLeft = (await Promise.all(identities.map((id) => api.relations(id)))).reduce((a, b) => a + b, 0);
if (relLeft !== 0) { serverErrors.push(`residual-relations:${relLeft}`); results.residualRelations = relLeft; }
if (serverErrors.length) {
  results.serverErrors = serverErrors;
  console.error(`[like] ${backend} FAILED: serverErrors=${JSON.stringify(serverErrors)}`);
  process.exitCode = 1;
} else {
  console.log(`[like] ${backend} ALL PASS (initial=${initialCount}, final=${results.finalCount}) → ${out}`);
}

function push(name, before, after, relations, req) {
  results.steps.push({
    name,
    before,
    after,
    delta: after - before,
    relations,
    httpRequests: req.requests,
    http2xx: req.ok,
    httpErrors: req.errors,
    http5xx: Object.entries(req.statusCounts).filter(([k]) => Number(k) >= 500).reduce((a, [, v]) => a + v, 0),
    statusCounts: req.statusCounts,
  });
}

function expect(name, cond, detail) {
  if (!cond) throw new Error(`${name} 断言失败: ${detail}`);
}

async function runConcurrent(n, fn) {
  const statusCounts = {};
  let ok = 0;
  let errors = 0;
  await Promise.all(
    Array.from({ length: n }, (_, i) =>
      fn(i).then(
        (r) => {
          const k = String(r?.status ?? 200);
          statusCounts[k] = (statusCounts[k] ?? 0) + 1;
          if (!r || r.status < 400) ok++;
        },
        (e) => {
          if (e && e.status) {
            const k = String(e.status);
            statusCounts[k] = (statusCounts[k] ?? 0) + 1;
            if (e.status >= 500) serverErrors.push(e.status);
          } else {
            errors++;
            statusCounts["err"] = (statusCounts["err"] ?? 0) + 1;
          }
        }
      )
    )
  );
  return { requests: n, ok, errors, statusCounts };
}

/* ---------------- Java ---------------- */
function javaAdapter() {
  const identities = JAVA_BENCH_USER_IDS;
  const mysql = (sql) =>
    execFileSync("docker", [
      "compose", "-f", `${labDir}compose.yaml`, "exec", "-T", "mysql",
      "mysql", "-N", "-B", "-ulab", "-plab", "lemo_lab", "-e", sql,
    ]).toString().trim();
  const like = async (userId, liked, timeoutMs) => {
    const ctrl = timeoutMs ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${base}/lab/v1/forum/posts/${post.legacyId}/like`, {
        method: "PUT",
        headers: { "content-type": "application/json", "X-Lab-User": String(userId) },
        body: JSON.stringify({ liked }),
        signal: ctrl?.signal,
      });
      if (!res.ok) { const e = new Error(`like ${res.status}: ${await res.text()}`); e.status = res.status; throw e; }
      return { status: res.status };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  return {
    identities,
    like,
    async count() {
      return Number(mysql(`SELECT likes FROM lab_posts WHERE legacy_id='${post.legacyId}'`));
    },
    async relations(userId) {
      return Number(mysql(`SELECT COUNT(*) FROM lab_likes WHERE user_id=${userId} AND post_id=${post.id}`));
    },
    async ensureUnliked(userId) {
      // 直接删库内行并回写计数，只用于套件前置/清理，不参与测量
      const removed = Number(mysql(`SELECT COUNT(*) FROM lab_likes WHERE user_id=${userId} AND post_id=${post.id}`));
      if (removed) {
        mysql(`DELETE FROM lab_likes WHERE user_id=${userId} AND post_id=${post.id}`);
        mysql(`UPDATE lab_posts SET likes=GREATEST(likes-${removed},0) WHERE id=${post.id}`);
      }
    },
  };
}

/* ---------------- PocketBase ---------------- */
async function pbAdapter() {
  const identities = [];
  for (let i = 1; i <= 4; i++) {
    const auth = await fetch(`${base}/api/collections/users/auth-with-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identity: `labload0${i}`, password: "labpass12345" }),
    });
    if (!auth.ok) throw new Error(`PB 登录 labload0${i} 失败 ${auth.status}；先跑 fixtures/pb-load-users.mjs`);
    const body = await auth.json();
    identities.push({ id: body.record.id, token: body.token });
  }
  const byId = new Map(identities.map((x) => [x.id, x]));
  const headersFor = (id) => ({
    "content-type": "application/json",
    authorization: byId.get(id)?.token ?? identities[0].token,
  });
  const findRow = async (userId) => {
    const qs = new URLSearchParams({
      filter: `ownerId="${userId}" && kind="like" && postId="${post.legacyId}"`,
      perPage: "50",
      skipTotal: "1",
    });
    const res = await fetch(`${base}/api/collections/user_interactions/records?${qs}`, {
      headers: headersFor(userId),
    });
    if (!res.ok) throw new Error(`PB list interactions ${res.status}`);
    return (await res.json()).items;
  };
  const like = async (userId, liked, timeoutMs) => {
    const ctrl = timeoutMs ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      if (liked) {
        const res = await fetch(`${base}/api/collections/user_interactions/records`, {
          method: "POST",
          headers: headersFor(userId),
          body: JSON.stringify({ ownerId: userId, kind: "like", postId: post.legacyId }),
          signal: ctrl?.signal,
        });
        if (!res.ok) { const e = new Error(`PB like ${res.status}`); e.status = res.status; throw e; }
        return { status: res.status };
      }
      const rows = await findRow(userId);
      let status = 200;
      for (const row of rows) {
        const res = await fetch(`${base}/api/collections/user_interactions/records/${row.id}`, {
          method: "DELETE",
          headers: headersFor(userId),
        });
        if (!res.ok) { const e = new Error(`PB unlike ${res.status}`); e.status = res.status; throw e; }
        status = res.status;
      }
      return { status };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  return {
    identities: identities.map((x) => x.id),
    like,
    async count() {
      const qs = new URLSearchParams({ filter: `legacyId="${post.legacyId}"`, perPage: "1" });
      const res = await fetch(`${base}/api/collections/posts/records?${qs}`, { headers: headersFor(identities[0].id) });
      if (!res.ok) throw new Error(`PB count ${res.status}`);
      return (await res.json()).items[0].likes;
    },
    async relations(userId) {
      return (await findRow(userId)).length;
    },
    async ensureUnliked(userId) {
      await like(userId, false);
    },
  };
}

async function jsonl(path) {
  const text = await readFile(path, "utf8");
  return text.trim().split("\n").map((l) => JSON.parse(l));
}

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) res[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return res;
}



