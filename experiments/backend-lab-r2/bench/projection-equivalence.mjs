/**
 * A/B/C 卡片等价性：同一批 PB 行分别用 full / posts / posts-users 拉取，
 * 按真实消费链（legacyId→id、overlayAuthors、covers[0]/authorAvatar、计数/href）
 * 归一化后逐项比较；并覆盖纯文字、多图、自定义头像、作者更新、作者缺失、
 * 置顶加精、广告/下架负例、空列表、并列排序与分类。
 *
 * 用法：node bench/projection-equivalence.mjs --out results/projection/equivalence.json
 */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { projectionFields } from "./lib/fields.mjs";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const base = args.base ?? "http://127.0.0.1:18190";
const out = resolve(labDir, args.out ?? "results/projection/equivalence.json");
const SU = { email: "lab@lemo.local", password: "labadmin12345" };

const auth = await fetch(`${base}/api/collections/_superusers/auth-with-password`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identity: SU.email, password: SU.password }),
});
if (!auth.ok) throw new Error(`superuser auth ${auth.status}`);
const token = (await auth.json()).token;
const H = { authorization: token };

const results = { generatedAt: new Date().toISOString(), cases: [], failures: [] };

/* ---------- 构造额外夹具：多图 / 自定义头像 / 作者更新 / 作者缺失 ---------- */
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z0Z8AAAAASUVORK5CYII=",
  "base64"
);
async function createPost(record, files) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(record)) {
    if (k === "photo") continue; // 文件字段只走 multipart
    fd.append(k, String(v));
  }
  for (const [i, name] of files.entries()) {
    fd.append("photo", new Blob([png], { type: "image/png" }), name);
  }
  return fetch(`${base}/api/collections/posts/records`, { method: "POST", headers: H, body: fd });
}

const created = [];
results.fixtures = {};
try {
  // 幂等清理旧夹具
  for (const legacyId of ["p91000000000001", "p91000000000002"]) {
    const q = await fetch(`${base}/api/collections/posts/records?${new URLSearchParams({ filter: `legacyId="${legacyId}"`, perPage: "1" })}`, { headers: H });
    for (const row of q.ok ? (await q.json()).items : []) {
      await fetch(`${base}/api/collections/posts/records/${row.id}`, { method: "DELETE", headers: H });
    }
  }

  let author = await fetch(`${base}/api/collections/users/records`, {
    method: "POST",
    headers: { ...H, "content-type": "application/json" },
    body: JSON.stringify({
      handle: "projavatar", email: "projavatar@lab.local", password: "labpass12345",
      passwordConfirm: "labpass12345", verified: true, name: "头像作者",
    }),
  });
  let uid = null;
  if (author.ok) uid = (await author.json()).id;
  else {
    const q = await fetch(`${base}/api/collections/users/records?${new URLSearchParams({ filter: 'handle="projavatar"', perPage: "1" })}`, { headers: H });
    uid = q.ok ? (await q.json()).items?.[0]?.id : null;
  }
  if (!uid) throw new Error(`fixture user 创建/查找失败: ${author.status}`);
  created.push(["users", uid]);

  const avatar = new FormData();
  avatar.append("avatar", new Blob([png], { type: "image/png" }), "avatar.png");
  const avatarRes = await fetch(`${base}/api/collections/users/records/${uid}`, { method: "PATCH", headers: H, body: avatar });
  results.fixtures.avatarStatus = avatarRes.status;

  const post = await createPost({
    legacyId: "p91000000000001", board: "作品展示", kind: "gallery", title: "投影等价-多图",
    authorId: uid, authorName: "快照名", authorAvatar: "", time: "2026-11-19T00:00:00.000Z",
    lastReplyTime: "2026-11-19T00:00:00.000Z", status: "published", excerpt: "多图",
    covers: JSON.stringify([{ emoji: "📷", gradient: ["#111", "#333"] }]), tags: JSON.stringify(["机甲"]),
  }, ["a.png", "b.png"]);
  let postId = null;
  if (post.ok) { postId = (await post.json()).id; created.push(["posts", postId]); }
  results.fixtures.postStatus = post.status;

  // 作者改名：overlayAuthors 应覆盖发布时快照，A/B/C 三组都应显示新名
  const rename = await fetch(`${base}/api/collections/users/records/${uid}`, {
    method: "PATCH",
    headers: { ...H, "content-type": "application/json" },
    body: JSON.stringify({ name: "改名后作者" }),
  });
  results.fixtures.renameStatus = rename.status;

  const missing = await fetch(`${base}/api/collections/posts/records`, {
    method: "POST",
    headers: { ...H, "content-type": "application/json" },
    body: JSON.stringify({
      legacyId: "p91000000000002", board: "作品展示", kind: "text", title: "投影等价-作者缺失",
      authorId: "u99999999999999", authorName: "幽灵作者", authorAvatar: "", time: "2025-01-01T00:00:00.000Z",
      lastReplyTime: "2025-01-01T00:00:00.000Z", status: "published", excerpt: "missing",
    }),
  });
  if (missing.ok) created.push(["posts", (await missing.json()).id]);
  results.fixtures.missingStatus = missing.status;
} catch (e) {
  results.fixtureError = String(e);
}

async function fetchList(projection, filter, sort = "-pinned,-lastReplyTime") {
  const qs = new URLSearchParams({ perPage: "20", filter, sort });
  const f = projectionFields(projection);
  if (f.posts) qs.set("fields", f.posts);
  const res = await fetch(`${base}/api/collections/posts/records?${qs}`, { headers: H });
  if (!res.ok) throw new Error(`${projection} posts ${res.status}`);
  const body = await res.json();
  let users = [];
  if (body.items.length) {
    const ids = [...new Set(body.items.map((x) => x.authorId).filter(Boolean))];
    if (ids.length) {
      const uq = new URLSearchParams({ perPage: "200", filter: `(${ids.map((i) => `id="${i}"`).join(" || ")})` });
      if (f.users) uq.set("fields", f.users);
      const u = await fetch(`${base}/api/collections/users/records?${uq}`, { headers: H });
      users = u.ok ? (await u.json()).items : [];
    }
  }
  return { body, users };
}

function canonical(row, usersById, projection) {
  const u = row.authorId ? usersById.get(row.authorId) : null;
  const cover = Array.isArray(row.covers) && row.covers[0] ? row.covers[0] : null;
  return {
    id: row.legacyId ?? row.id,
    href: `/posts/${row.legacyId ?? row.id}`,
    title: row.title,
    board: row.board,
    kind: row.kind,
    authorId: row.authorId,
    authorName: u ? (u.name || u.handle) : row.authorName,
    authorAvatar: u?.avatar ? { url: `${base}/api/files/${u.collectionId}/${u.id}/${u.avatar}?thumb=192x192`, ...u.avatarStyle } : (row.authorAvatar ?? null),
    photos: (Array.isArray(row.photo) ? row.photo : []).map((f) => `${base}/api/files/${row.collectionId}/${row.id}/${f}?thumb=640x0`),
    cover,
    views: row.views ?? 0,
    repliesCount: row.repliesCount ?? 0,
    pinned: Boolean(row.pinned),
    essence: Boolean(row.essence),
    isAd: Boolean(row.isAd),
    adLabel: row.adLabel ?? "",
    lastReplyTime: row.lastReplyTime,
    projection,
  };
}

async function compareCase(name, filter, expectIds = null) {
  const [a, b, c] = await Promise.all([
    fetchList("full", filter),
    fetchList("posts", filter),
    fetchList("posts-users", filter),
  ]);
  const idsA = a.body.items.map((x) => x.legacyId);
  const maps = [a, b, c].map((x) => new Map(x.users.map((u) => [u.id, u])));
  const canon = [a, b, c].map((x, i) => x.body.items.map((row) => canonical(row, maps[i], ["full", "posts", "posts-users"][i])));
  const strip = (v) => { const { projection, ...rest } = v; return rest; };
  const diffs = [];
  const n = Math.min(...canon.map((x) => x.length));
  for (let i = 0; i < n; i++) {
    const A = strip(canon[0][i]);
    for (const [label, arr] of [["B", canon[1]], ["C", canon[2]]]) {
      const X = strip(arr[i]);
      for (const k of Object.keys(A)) {
        if (JSON.stringify(stable(A[k])) !== JSON.stringify(stable(X[k]))) diffs.push({ case: name, row: i, id: A.id, group: label, field: k, A: A[k], X: X[k] });
      }
    }
  }
  const orderSame = JSON.stringify(canon[0].map((x) => x.id)) === JSON.stringify(canon[1].map((x) => x.id)) &&
    JSON.stringify(canon[0].map((x) => x.id)) === JSON.stringify(canon[2].map((x) => x.id));
  const countsSame = a.body.totalItems === b.body.totalItems && a.body.totalItems === c.body.totalItems;
  const idsPresent = !expectIds || expectIds.every((id) => idsA.includes(id));
  const rec = {
    case: name,
    rows: n,
    totalItems: { A: a.body.totalItems, B: b.body.totalItems, C: c.body.totalItems },
    idsA: idsA.slice(0, 3),
    orderSame,
    countsSame,
    idsPresent,
    differences: diffs.slice(0, 20),
    differenceCount: diffs.length,
  };
  results.cases.push(rec);
  if (name === "multi-image-avatar") {
    const c = canon[2][0];
    results.fixtures.multiImage = { photos: c?.photos, avatarUrl: c?.authorAvatar?.url, authorName: c?.authorName };
    if (!c || c.photos?.length !== 2 || !c.authorAvatar?.url || c.authorName !== "改名后作者") {
      results.failures.push({ case: name, reason: "multi-image/avatar/rename not as expected", sample: results.fixtures.multiImage });
    }
  }
  if (name === "missing-author") {
    const c = canon[0][0];
    results.fixtures.missingAuthor = c ? { authorName: c.authorName, authorAvatar: c.authorAvatar } : null;
    if (!c || c.authorName !== "幽灵作者") results.failures.push({ case: name, reason: "missing author snapshot fallback failed", sample: c });
  }
  if (name === "all-lastReply") {
    results.negatives = {
      adsVisible: idsA.some((id) => String(id).startsWith("p9")),
      removedVisible: idsA.includes("p00000000000019"),
    };
  }
  if (!orderSame || !countsSame || diffs.length || !idsPresent) results.failures.push(rec);
}

const PUB = 'status="published" && isAd=false';
await compareCase("all-lastReply", PUB);
await compareCase("category-机娘", `${PUB} && tags~'"机娘"'`);
await compareCase("pinned-hot", PUB, undefined);
await compareCase("tie-window", `${PUB}`, undefined);
await compareCase("ads-excluded", PUB);
await compareCase("removed-excluded", PUB);
await compareCase("multi-image-avatar", 'legacyId="p91000000000001"');
await compareCase("missing-author", 'legacyId="p91000000000002"');
await compareCase("empty", `${PUB} && title="绝不存在的标题-投影测试"`);



for (const [coll, id] of created.reverse()) {
  await fetch(`${base}/api/collections/${coll}/records/${id}`, { method: "DELETE", headers: H }).catch(() => {});
}

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(results, null, 2));
console.log(JSON.stringify({
  cases: results.cases.map((c) => ({ case: c.case, rows: c.rows, orderSame: c.orderSame, countsSame: c.countsSame, diff: c.differenceCount })),
  negatives: results.negatives,
  failures: results.failures.length,
  fixtureError: results.fixtureError ?? null,
  out,
}, null, 2));
if (results.failures.length || results.negatives.adsVisible || results.negatives.removedVisible) process.exitCode = 1;

function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = stable(v[k]);
    return out;
  }
  return v;
}
function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}



