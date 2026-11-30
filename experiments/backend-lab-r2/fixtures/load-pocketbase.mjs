#!/usr/bin/env node
/**
 * LEMO backend-lab 对照组：把 fixtures/out/*.jsonl 直写进 PocketBase 的 SQLite。
 *
 * 用法：node fixtures/load-pocketbase.mjs <data.db 路径> <out 目录>
 * 例：  node fixtures/load-pocketbase.mjs .data/pb_data/data.db fixtures/out
 *
 * 前置：**PocketBase 必须已停止**。本脚本直写库、不触发 pb_hooks（点赞计数必须已由
 * posts.likes 承担，不靠钩子回填）。若检测到 data.db-wal 异常大只警告不阻断（提示可能
 * 未 checkpoint）；若数据库被占用（PB 仍在运行）会以明确错误退出。
 *
 * 步骤：打开 DB → 事务内清空 posts/comments/notifications/user_interactions/post_views
 *       与既有 lab* 用户 → 批量插入 users/posts/likes → 事务内校验（行数、每帖 likes
 *       与点赞行数一致、无重复 (ownerId,postId)…）→ 提交 → ANALYZE → 关闭并打印计数。
 * 任何不一致 exit 1（事务回滚，库保持装载前状态）。
 *
 * 列名/格式以 tools/inspect-pb-schema.mjs 的真实库输出为准（PB v0.40.5）。
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const PB_TS_FALLBACK = "2026-11-24 00:00:00.000Z";
const WAL_WARN_BYTES = 64 * 1024 * 1024; // 超过 64MiB 只警告，不阻断

/* ---------- 参数 ---------- */
function usage(code = 0) {
  const msg = [
    "用法: node fixtures/load-pocketbase.mjs <data.db 路径> <out 目录>",
    "  data.db : PocketBase 的 SQLite 文件（服务必须先停止；会先检查 -wal 大小并警告）",
    "  out     : generate.mjs 的输出目录（users/posts/likes.jsonl + meta.json）",
  ].join("\n");
  (code === 0 ? console.log : console.error)(msg);
  process.exit(code);
}
if (process.argv.includes("-h") || process.argv.includes("--help")) usage(0);
if (process.argv.length < 4) usage(2);
const dbPath = path.resolve(process.argv[2]);
const outDir = path.resolve(process.argv[3]);

/* ---------- 常量：PB 直写格式 ---------- */
const LAB_USER_WHERE = "(handle LIKE 'lab%' OR email LIKE 'lab%')";
const AVATAR_EMOJIS = ["🦅", "🔧", "🐱", "👑", "🚀", "🎨", "🍃", "⚙️", "🛰️", "🎯"];
const AVATAR_GRADIENTS = [
  ["#2e65cf", "#7aa5f0"],
  ["#b45309", "#e8a04c"],
  ["#c43a3a", "#f08a8a"],
  ["#6b46c1", "#b794f4"],
  ["#1e3a8a", "#2e65cf"],
  ["#0f766e", "#3bb3a1"],
  ["#257a55", "#6fc79a"],
  ["#44403c", "#a8a29e"],
  ["#0c4a6e", "#38bdf8"],
  ["#831843", "#ec4899"],
];
const COVER_EMOJIS = ["🤖", "✨", "🔭", "🏜️", "⚙️", "🛡️", "🏎️", "🖌️", "📦", "🗡️"];

/* ---------- 确定性派生（与 generate.mjs 的 ID 规则对齐） ---------- */
const pad = (n, w) => String(n).padStart(w, "0");
function b36(n, w) {
  return n.toString(36).padStart(w, "0");
}
const userPbId = (id) => "u" + pad(id, 14); // 15 位 [a-z0-9]
const postPbId = (id) => "p" + b36(id, 14); // 15 位 [a-z0-9]
const likePbId = (i) => "l" + b36(i, 14); // 15 位 [a-z0-9]
function avatarStyleJson(userId) {
  const emoji = AVATAR_EMOJIS[userId % AVATAR_EMOJIS.length];
  const gradient = AVATAR_GRADIENTS[(userId * 7) % AVATAR_GRADIENTS.length];
  return JSON.stringify({ emoji, gradient });
}
function tokenKey(seed, userId) {
  return createHash("sha256")
    .update(`${seed}:tokenKey:${userId}`, "utf8")
    .digest("hex")
    .slice(0, 40); // PB tokenKey 允许 30..60 位 [a-zA-Z0-9]
}
function pbTs(isoStr) {
  // "2026-01-01T00:00:00.000Z" -> "2026-01-01 00:00:00.000Z"（PB 风格）
  if (typeof isoStr !== "string" || isoStr.length < 23) throw new Error(`非法时间: ${isoStr}`);
  return `${isoStr.slice(0, 10)} ${isoStr.slice(11, 23)}Z`;
}

/* ---------- 读取输入 ---------- */
function readJsonl(file) {
  const text = readFileSync(file, "utf8");
  const trimmed = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (!trimmed) return [];
  return trimmed.split("\n").map((line, i) => {
    try {
      return JSON.parse(line);
    } catch (err) {
      throw new Error(`${path.basename(file)} 第 ${i + 1} 行 JSON 解析失败: ${err.message}`);
    }
  });
}
const fsize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(2) + " MiB" : (b / 1024).toFixed(1) + " KiB");
const log = (msg) => process.stdout.write(msg + "\n");
const fail = (msg) => {
  throw new Error(msg);
};
function check(cond, label, detail) {
  if (!cond) fail(`${label}${detail ? "：" + detail : ""}`);
  log(`  ✓ ${label}${detail ? "  " + detail : ""}`);
}

/* ---------- 主流程 ---------- */
async function main() {
  for (const f of ["users.jsonl", "posts.jsonl", "likes.jsonl", "meta.json"]) {
    if (!existsSync(path.join(outDir, f))) fail(`缺少输入文件 ${path.join(outDir, f)}（先跑 generate.mjs）`);
  }
  if (!existsSync(dbPath)) fail(`找不到数据库文件 ${dbPath}`);
  // 在线探测：若目标是 PB 实时数据目录（.data/pb_data/data.db）则硬拦截；其它副本只提示。
  if (await isLikelyPbOnline()) {
    const isLiveData = /[\\/]\.data[\\/]pb_data[\\/]/i.test(dbPath) || /pb_data[\\/]data\.db$/i.test(dbPath);
    if (isLiveData) {
      fail("检测到 PocketBase 在线，且目标是其实时数据目录 .data/pb_data/data.db——请先停止 PocketBase 再装载");
    }
    log("  ⚠ 检测到本机 18190 有 PocketBase 在线；目标库是独立副本/其它文件，继续（若该实例正使用此文件，请先停服）");
  }

  // 0) WAL 前置提示（大 WAL 只警告不阻断，契约要求）
  const walPath = dbPath + "-wal";
  if (existsSync(walPath)) {
    const walBytes = statSync(walPath).size;
    if (walBytes > WAL_WARN_BYTES) {
      log(`  ⚠ data.db-wal = ${fsize(walBytes)}（> 64 MiB）：PocketBase 可能未停止/未 checkpoint，建议先停服，继续执行`);
    } else {
      log(`  · data.db-wal = ${fsize(walBytes)}（正常范围，继续）`);
    }
  }

  /* ---- 1) 读种子数据 ---- */
  log("▸ 读取 fixtures/out …");
  const users = readJsonl(path.join(outDir, "users.jsonl"));
  const posts = readJsonl(path.join(outDir, "posts.jsonl"));
  const likes = readJsonl(path.join(outDir, "likes.jsonl"));
  const meta = JSON.parse(readFileSync(path.join(outDir, "meta.json"), "utf8"));
  const seed = Number.isInteger(meta.seed) ? meta.seed : 0;
  const PB_TS = typeof meta.pbTimestamp === "string" ? meta.pbTimestamp : PB_TS_FALLBACK;
  log(`  users=${users.length} posts=${posts.length} likes=${likes.length} seed=${seed} pbTimestamp=${PB_TS}`);

  // 入参一致性：meta 与行数必须匹配（防止 out 目录内容错配）
  if (meta.scale) {
    if (meta.scale.users !== users.length) fail(`meta.scale.users=${meta.scale.users} 与 users.jsonl=${users.length} 不一致`);
    if (meta.scale.posts !== posts.length) fail(`meta.scale.posts=${meta.scale.posts} 与 posts.jsonl=${posts.length} 不一致`);
    if (meta.scale.likes !== likes.length) fail(`meta.scale.likes=${meta.scale.likes} 与 likes.jsonl=${likes.length} 不一致`);
  }

  // 预构建映射
  const userById = new Map();
  const userPbIdSet = new Set();
  for (const u of users) {
    if (!Number.isInteger(u.id) || u.id < 1) fail(`users.jsonl 非法 id: ${JSON.stringify(u)}`);
    if (u.pbId !== userPbId(u.id)) fail(`users.jsonl pbId 规则不符: ${u.pbId} != ${userPbId(u.id)}`);
    userById.set(u.id, u);
    userPbIdSet.add(u.pbId);
  }
  const postByNumId = new Map();
  const expectedLikeCount = new Map(); // legacyId -> 点赞行数（用于校验）
  for (const p of posts) {
    if (!Number.isInteger(p.id) || p.id < 1) fail(`posts.jsonl 非法 id: ${JSON.stringify(p).slice(0, 120)}`);
    if (p.legacyId !== "p" + pad(p.id, 14)) fail(`posts.jsonl legacyId 规则不符: ${p.legacyId}`);
    postByNumId.set(p.id, p);
  }
  for (const l of likes) {
    if (!userById.has(l.userId)) fail(`likes.jsonl 指向不存在的 userId=${l.userId}`);
    const p = postByNumId.get(l.postId);
    if (!p) fail(`likes.jsonl 指向不存在的 postId=${l.postId}`);
    if (p.status !== "published") fail(`likes.jsonl 点赞落在非 published 帖子 postId=${l.postId}`);
    const lid = p.legacyId;
    expectedLikeCount.set(lid, (expectedLikeCount.get(lid) ?? 0) + 1);
  }
  for (const p of posts) {
    const want = expectedLikeCount.get(p.legacyId) ?? 0;
    if (p.likes !== want) fail(`posts.jsonl likes 与 likes.jsonl 行数不一致: ${p.legacyId} ${p.likes} != ${want}`);
  }

  /* ---- 2) 打开数据库 + 事务 ---- */
  log(`▸ 打开 ${dbPath}`);
  const db = new DatabaseSync(dbPath);
  let inTx = false;
  const done = () => {
    try {
      db.close();
    } catch {
      /* noop */
    }
  };
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    // 结构自检：缺列时快速失败并指路 tools/inspect-pb-schema.mjs
    const required = {
      users: [
        "id", "created", "updated", "email", "emailVisibility", "verified", "name", "password",
        "tokenKey", "handle", "bio", "avatarStyle", "official", "isAdmin", "isBanned",
        "bannedUntil", "gender", "region", "avatar",
      ],
      posts: [
        "id", "created", "updated", "legacyId", "board", "kind", "title", "authorId", "authorName",
        "authorAvatar", "time", "lastReplyTime", "likes", "views", "excerpt", "covers", "tags",
        "comments", "isAd", "adLabel", "linkedModelId", "linkedSetIds", "featured", "repliesCount",
        "pinned", "essence", "status", "removedAt", "modNote", "photo",
      ],
      user_interactions: ["id", "kind", "ownerId", "postId", "created", "updated"],
    };
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
    );
    for (const [table, cols] of Object.entries(required)) {
      if (!tables.has(table)) fail(`真实库缺少表 ${table}（先用 PB 应用迁移）`);
      const have = new Set(db.prepare(`PRAGMA table_info(${JSON.stringify(table)})`).all().map((r) => r.name));
      const missing = cols.filter((c) => !have.has(c));
      if (missing.length > 0) {
        fail(`表 ${table} 缺列: ${missing.join(",")}（用 tools/inspect-pb-schema.mjs 复核真实 schema）`);
      }
    }
    for (const t of ["comments", "notifications", "post_views"]) {
      if (!tables.has(t)) fail(`真实库缺少表 ${t}（先用 PB 应用迁移）`);
    }

    db.exec("BEGIN IMMEDIATE;");
    inTx = true;
    log("▸ 事务开始，清空既有数据 …");

    const delCounts = {};
    for (const table of ["user_interactions", "post_views", "comments", "notifications", "posts"]) {
      const r = db.prepare(`DELETE FROM ${table}`).run();
      if (table !== "posts") delCounts[table] = Number(r.changes);
    }
    const labUsers = db.prepare(`SELECT id FROM users WHERE ${LAB_USER_WHERE}`).all();
    db.prepare(`DELETE FROM users WHERE ${LAB_USER_WHERE}`).run();
    log(`  清空: user_interactions=${delCounts.user_interactions} post_views=${delCounts.post_views} comments=${delCounts.comments} notifications=${delCounts.notifications} 既有 lab* 用户=${labUsers.length}`);

    /* ---- 3) 批量插入 ---- */
    log("▸ 插入 users …");
    const insUser = db.prepare(
      `INSERT INTO users (id,created,updated,email,emailVisibility,verified,name,password,tokenKey,
         handle,bio,avatarStyle,official,isAdmin,isBanned,bannedUntil,gender,region,avatar)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    );
    for (const u of users) {
      insUser.run(
        u.pbId, PB_TS, PB_TS, `lab${u.id}@lab.local`, 0, 1, u.name, "",
        tokenKey(seed, u.id), u.handle, "", avatarStyleJson(u.id), 0, 0, 0, "", "", "", ""
      );
    }
    log(`  ✓ users: ${users.length}`);

    log("▸ 插入 posts …");
    const insPost = db.prepare(
      `INSERT INTO posts (id,created,updated,legacyId,board,kind,title,authorId,authorName,
         authorAvatar,time,lastReplyTime,likes,views,excerpt,covers,tags,comments,isAd,adLabel,
         linkedModelId,linkedSetIds,featured,repliesCount,pinned,essence,status,removedAt,modNote,photo)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    );
    for (const p of posts) {
      const author = userById.get(p.authorId);
      if (!author) fail(`posts.jsonl authorId=${p.authorId} 不在 users.jsonl`);
      const isGallery = p.id % 10 < 6;
      const covers = isGallery
        ? JSON.stringify(
            Array.from({ length: 1 + (p.id % 3) }, (_, k) => ({
              emoji: COVER_EMOJIS[(p.id + k * 3) % COVER_EMOJIS.length],
              gradient:
                AVATAR_GRADIENTS[(p.id * 7 + k * 3) % AVATAR_GRADIENTS.length],
            }))
          )
        : "[]";
      insPost.run(
        postPbId(p.id), // id
        pbTs(p.time), // created = time（契约：仅排查用）
        pbTs(p.lastReplyTime), // updated
        p.legacyId,
        p.board,
        isGallery ? "gallery" : "text",
        p.title,
        author.pbId, // authorId = 用户 PB id（15 位）
        p.authorName,
        avatarStyleJson(p.authorId), // authorAvatar JSON
        p.time, // 契约规定：ISO UTC Z
        p.lastReplyTime,
        p.likes,
        p.views,
        p.excerpt,
        covers,
        JSON.stringify(p.tags),
        "[]", // comments（外置集合本实验不装评论）
        0, // isAd
        "", // adLabel
        "", // linkedModelId
        null, // linkedSetIds（可空写 NULL）
        0, // featured
        p.repliesCount,
        p.pinned ? 1 : 0,
        p.essence ? 1 : 0,
        p.status,
        "", // removedAt（可空 DateField，空串=未设置）
        "", // modNote
        "[]" // photo
      );
    }
    log(`  ✓ posts: ${posts.length}`);

    log("▸ 插入 user_interactions（点赞）…");
    const insLike = db.prepare(
      "INSERT INTO user_interactions (id,kind,ownerId,postId,created,updated) VALUES (?,?,?,?,?,?)"
    );
    for (let i = 0; i < likes.length; i++) {
      const l = likes[i];
      const p = postByNumId.get(l.postId);
      const ts = pbTs(l.time);
      insLike.run(likePbId(i + 1), "like", userPbId(l.userId), p.legacyId, ts, ts);
      if ((i + 1) % 100000 === 0) log(`  … ${i + 1}/${likes.length}`);
    }
    log(`  ✓ user_interactions(kind=like): ${likes.length}`);

    /* ---- 4) 事务内校验（不一致 → 抛错 → 回滚） ---- */
    log("▸ 校验 …");
    const one = (sql) => Object.values(db.prepare(sql).get())[0];

    check(one("SELECT COUNT(*) FROM posts") === posts.length, "posts 行数一致");
    check(
      one("SELECT COUNT(*) FROM users WHERE " + LAB_USER_WHERE) === users.length,
      "lab* 用户行数一致"
    );
    check(
      one("SELECT COUNT(*) FROM user_interactions WHERE kind='like'") === likes.length,
      "点赞行数一致"
    );
    check(one("SELECT COUNT(*) FROM comments") === 0, "comments 已清空");
    check(one("SELECT COUNT(*) FROM notifications") === 0, "notifications 已清空");
    check(one("SELECT COUNT(*) FROM post_views") === 0, "post_views 已清空");

    const badLikes = one(
      `SELECT COUNT(*) FROM (
         SELECT p.id AS pid, p.likes AS likes, COALESCE(l.c, 0) AS cnt
         FROM posts p
         LEFT JOIN (SELECT postId, COUNT(*) AS c FROM user_interactions WHERE kind='like' GROUP BY postId) l
           ON l.postId = p.legacyId
         WHERE p.likes != COALESCE(l.c, 0)
       )`
    );
    check(badLikes === 0, "每帖 posts.likes == 点赞行数", `不一致 ${badLikes} 帖`);

    const sumLikes = one("SELECT COALESCE(SUM(likes), 0) FROM posts");
    check(sumLikes === likes.length, "posts.likes 总和 == 点赞行数", `${sumLikes}`);

    const dupPairs = one(
      `SELECT COUNT(*) FROM (
         SELECT ownerId, postId, COUNT(*) AS c FROM user_interactions
         WHERE kind='like' GROUP BY ownerId, postId HAVING c > 1
       )`
    );
    check(dupPairs === 0, "无重复 (ownerId,postId)", `重复 ${dupPairs} 对`);

    const badRefs = one(
      `SELECT COUNT(*) FROM user_interactions ui
         LEFT JOIN posts p ON p.legacyId = ui.postId
       WHERE p.id IS NULL OR p.status != 'published'`
    );
    check(badRefs === 0, "点赞全部指向 published 帖", `越界 ${badRefs} 条`);

    const badAuthors = one(
      "SELECT COUNT(*) FROM posts p LEFT JOIN users u ON u.id = p.authorId WHERE u.id IS NULL"
    );
    check(badAuthors === 0, "posts.authorId 全部存在", `悬空 ${badAuthors} 条`);

    const pubCount = one("SELECT COUNT(*) FROM posts WHERE status='published'");
    check(
      pubCount === posts.filter((p) => p.status === "published").length,
      "published 帖数一致",
      `${pubCount}`
    );

    db.exec("COMMIT;");
    inTx = false;
    log("✓ 事务已提交");

    /* ---- 5) ANALYZE + 关闭 ---- */
    log("▸ ANALYZE …");
    db.exec("ANALYZE;");
    log("  ✓ ANALYZE 完成");

    const finalCounts = {
      "users(lab*)": one("SELECT COUNT(*) FROM users WHERE " + LAB_USER_WHERE),
      "users(全部)": one("SELECT COUNT(*) FROM users"),
      posts: one("SELECT COUNT(*) FROM posts"),
      "posts(published)": one("SELECT COUNT(*) FROM posts WHERE status='published'"),
      "user_interactions(like)": one("SELECT COUNT(*) FROM user_interactions WHERE kind='like'"),
      "user_interactions(全部)": one("SELECT COUNT(*) FROM user_interactions"),
      comments: one("SELECT COUNT(*) FROM comments"),
      notifications: one("SELECT COUNT(*) FROM notifications"),
      "post_views": one("SELECT COUNT(*) FROM post_views"),
    };
    log("▸ 最终计数");
    for (const [k, v] of Object.entries(finalCounts)) log(`  ${k.padEnd(26)} ${v}`);
    const walNow = existsSync(walPath) ? statSync(walPath).size : 0;
    if (walNow > 0) log(`  · data.db-wal 现为 ${fsize(walNow)}（PB 启动后会自动 checkpoint）`);
    log("✓ LOAD OK");
    done();
    process.exitCode = 0;
  } catch (err) {
    if (inTx) {
      try {
        db.exec("ROLLBACK;");
        log("  · 已回滚事务，库保持装载前状态");
      } catch {
        /* noop */
      }
    }
    done();
    throw err;
  }
}

/**
 * 非破坏性在线探测：PB 运行时会占用数据库。这里只做 HTTP 健康探测（127.0.0.1 默认端口族），
 * 探测不到不阻断（可能是自定义端口/已停服）；真正的写占用由 BEGIN IMMEDIATE 的 busy 暴露。
 */
async function isLikelyPbOnline() {
  const candidates = ["http://127.0.0.1:18190/api/health", "http://127.0.0.1:8090/api/health"];
  for (const url of candidates) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(600) });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.code === 200) return true;
      }
    } catch {
      /* 未启动/不可达 → 正常 */
    }
  }
  return false;
}

main().catch((err) => {
  console.error(`✗ 装载失败: ${err && err.message ? err.message : err}`);
  if (err && err.stack) console.error(err.stack.split("\n").slice(1, 4).join("\n"));
  process.exit(1);
});
