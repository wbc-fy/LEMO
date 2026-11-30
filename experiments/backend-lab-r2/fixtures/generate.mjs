#!/usr/bin/env node
/**
 * LEMO backend-lab 确定性种子生成器（契约唯一真相源 = CONTRACT.md §1）
 *
 * 产出（默认 fixtures/out/）：
 *   users.jsonl       10,000 行  {id,pbId,handle,name}
 *   posts.jsonl      100,000 行  （按 id 升序）
 *   likes.jsonl      300,000 行  （按 postId,userId 升序）
 *   tie-posts.jsonl       10 行  （游标并列夹具：同一 lastReplyTime/repliesCount/likes，
 *                                 这 10 行同时存在于 posts.jsonl 中，是它的子集视图，
 *                                 两边装载不会产生计数差）
 *   mysql.sql                   （USE lemo_lab; DELETE 清表 + 批量 INSERT，单语句 ≤1MB）
 *   meta.json                   （seed/规模/分布/文件 sha256；不含时间戳 → 可逐字节复现）
 *
 * 确定性：自实现 mulberry32 PRNG，全程禁用 Math.random / Date.now / 随机 UUID；
 * 同一 seed + 同一规模参数 → 全部输出文件逐字节一致（meta.sha256 可自证）。
 *
 * 用法：
 *   node fixtures/generate.mjs
 *   node fixtures/generate.mjs --seed 20261124 --users 50 --posts 500 --likes 1000 --out %TEMP%\lab-out
 */
import { createHash } from "node:crypto";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULTS = { seed: 20261124, users: 10000, posts: 100000, likes: 300000 };

/* ---------- 契约常量 ---------- */
const TIME_START = Date.UTC(2025, 4, 1, 0, 0, 0, 0); // 2025-05-01T00:00:00.000Z
const TIME_END = Date.UTC(2026, 10, 24, 0, 0, 0, 0); // 2026-11-24T00:00:00.000Z
const BOARDS = ["作品展示", "制作交流", "模型讨论", "堆积收藏", "求助问答"];
const BOARD_WEIGHTS = [0.3, 0.55, 0.75, 0.9, 1.0];
const CATEGORIES = ["机娘", "机甲", "其他"];
const CATEGORY_SHARE = [0.35, 0.45, 0.2];
const SECOND_TAG = {
  机娘: ["素组", "涂装", "改件"],
  机甲: ["旧化", "水贴", "内构"],
  其他: ["收纳", "工具", "求助"],
};
const PINNED_TOTAL = 20;
const TIE_TOTAL = 10;
const TIE_LIKES = 5;
const TIE_REPLIES = 7;
const TIE_LAST_REPLY = "2026-11-20T00:00:00.000Z"; // 早于 TIME_END，必然 ≥ 并列帖 time
const HOT_SHARE = 0.02;
const HOT_REPLIES_MIN = 50;
const HOT_REPLIES_MAX = 500;
const MAX_SQL_STMT_BYTES = 512 * 1024; // 契约上限 1MB，留一倍余量

/* ---------- 命令行 ---------- */
function usage(code = 0) {
  const msg = `用法: node fixtures/generate.mjs [--seed N] [--users N] [--posts N] [--likes N] [--out DIR]
  默认: seed=${DEFAULTS.seed} users=${DEFAULTS.users} posts=${DEFAULTS.posts} likes=${DEFAULTS.likes}
  输出: <out>/users.jsonl posts.jsonl likes.jsonl tie-posts.jsonl meta.json mysql.sql`;
  (code === 0 ? console.log : console.error)(msg);
  process.exit(code);
}
function parseArgs(argv) {
  const opts = { ...DEFAULTS, out: path.join(HERE, "out") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") usage(0);
    const take = (name) => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) {
        console.error(`✗ 参数 ${name} 缺少数值`);
        process.exit(2);
      }
      return v;
    };
    if (a === "--seed") opts.seed = Number(take("--seed"));
    else if (a === "--users") opts.users = Number(take("--users"));
    else if (a === "--posts") opts.posts = Number(take("--posts"));
    else if (a === "--likes") opts.likes = Number(take("--likes"));
    else if (a === "--out") opts.out = path.resolve(take("--out"));
    else {
      console.error(`✗ 未知参数: ${a}`);
      usage(2);
    }
  }
  for (const k of ["seed", "users", "posts", "likes"]) {
    if (!Number.isInteger(opts[k]) || opts[k] <= 0) {
      console.error(`✗ --${k} 必须是正整数，收到 ${opts[k]}`);
      process.exit(2);
    }
  }
  if (opts.seed > 0x7fffffff) {
    console.error("✗ --seed 需 ≤ 2147483647");
    process.exit(2);
  }
  if (opts.users > 99999) {
    console.error("✗ --users 需 ≤ 99999（handle 只有 5 位补零）");
    process.exit(2);
  }
  if (opts.posts < 40) {
    console.error("✗ --posts 需 ≥ 40（需容纳 20 条 pinned + 10 条并列夹具）");
    process.exit(2);
  }
  if (opts.users < TIE_LIKES * 2) {
    console.error(`✗ --users 需 ≥ ${TIE_LIKES * 2}`);
    process.exit(2);
  }
  return opts;
}

/* ---------- 确定性 PRNG（mulberry32，禁 Math.random） ---------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rngInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function pickWeighted(rng) {
  const r = rng();
  for (let i = 0; i < BOARD_WEIGHTS.length; i++) if (r < BOARD_WEIGHTS[i]) return BOARDS[i];
  return BOARDS[BOARDS.length - 1];
}

/* ---------- 小工具 ---------- */
const pad = (n, w) => String(n).padStart(w, "0");
const iso = (ms) => new Date(ms).toISOString(); // 恒为 YYYY-MM-DDTHH:MM:SS.sssZ
const mysqlDate = (isoStr) => `${isoStr.slice(0, 10)} ${isoStr.slice(11, 23)}`;
const sqlStr = (s) =>
  "'" + String(s).replace(/\\/g, "\\\\").replace(/'/g, "''") + "'";
const sha256Hex = (s) => createHash("sha256").update(s, "utf8").digest("hex");

/** 流式写文件并同步累计 sha256 / 字节数 / 行数 */
function hashSink(filePath) {
  const stream = createWriteStream(filePath, { encoding: "utf8" });
  const hash = createHash("sha256");
  let bytes = 0;
  let lines = 0;
  let failed = null;
  stream.on("error", (err) => {
    failed = err;
  });
  return {
    async raw(text) {
      const buf = Buffer.from(text, "utf8");
      hash.update(buf);
      bytes += buf.length;
      if (failed) throw failed;
      if (!stream.write(buf)) await new Promise((res) => stream.once("drain", res));
      if (failed) throw failed;
    },
    async line(text) {
      lines++;
      await this.raw(text + "\n");
    },
    async end() {
      await new Promise((res, rej) => {
        stream.end(res);
        stream.once("error", rej);
      });
      if (failed) throw failed;
      return { sha256: hash.digest("hex"), bytes, lines };
    },
  };
}

/* ---------- 生成 ---------- */
function buildUsers(count) {
  const users = [];
  for (let id = 1; id <= count; id++) {
    users.push({
      id,
      pbId: "u" + pad(id, 14), // PB 合法 15 位 ID
      handle: "lab" + pad(id, 5),
      name: "实验用户" + pad(id, 5),
    });
  }
  return users;
}

function buildPosts(opts, users, rng) {
  const n = opts.posts;
  const span = TIME_END - TIME_START;

  // ① 固定夹具 id：并列夹具 10 条（范围中部）+ pinned 20 条（5 条落在最小 id 段）
  const tieStart = Math.max(1, Math.min(n - TIE_TOTAL, Math.floor(n * 0.5)));
  const tieIds = [];
  for (let i = 0; i < TIE_TOTAL; i++) tieIds.push(tieStart + i);
  const tieSet = new Set(tieIds);

  const pinnedIds = new Set();
  const lowPool = [];
  for (let i = 1; i <= Math.min(80, n); i++) if (!tieSet.has(i)) lowPool.push(i);
  shuffle(lowPool, rng);
  for (const id of lowPool) {
    if (pinnedIds.size >= 5) break;
    pinnedIds.add(id);
  }
  let guard = 0;
  while (pinnedIds.size < PINNED_TOTAL) {
    if (++guard > n * 20 + 1000) throw new Error("pinned 夹具采样失败");
    const id = rngInt(rng, 1, n);
    if (!tieSet.has(id)) pinnedIds.add(id);
  }

  const forcedPublished = new Set([...pinnedIds, ...tieIds]);

  // ② 状态：published 97% / removed 2% / draft 0.5% / pending 0.5%（取整 + 固定夹具优先 published）
  const removedN = Math.round(n * 0.02);
  const draftN = Math.round(n * 0.005);
  const pendingN = Math.round(n * 0.005);
  const publishedN = n - removedN - draftN - pendingN;
  if (publishedN < forcedPublished.size) {
    throw new Error(
      `posts=${n} 太小：published=${publishedN} 容不下固定夹具 ${forcedPublished.size} 条`
    );
  }
  const statuses = new Array(n + 1).fill("");
  for (const id of forcedPublished) statuses[id] = "published";
  const restIds = [];
  for (let id = 1; id <= n; id++) if (!forcedPublished.has(id)) restIds.push(id);
  shuffle(restIds, rng);
  let cursor = 0;
  const assign = (status, count) => {
    for (let k = 0; k < count; k++) statuses[restIds[cursor++]] = status;
  };
  assign("published", publishedN - forcedPublished.size);
  assign("removed", removedN);
  assign("draft", draftN);
  assign("pending", pendingN);

  // ③ 分类：机娘 35% / 机甲 45% / 其他 20%（精确条数）
  const catCounts = [
    Math.round(n * CATEGORY_SHARE[0]),
    Math.round(n * CATEGORY_SHARE[1]),
  ];
  catCounts.push(n - catCounts[0] - catCounts[1]);
  const categories = new Array(n + 1).fill("");
  const catOrder = [];
  for (let ci = 0; ci < CATEGORIES.length; ci++)
    for (let k = 0; k < catCounts[ci]; k++) catOrder.push(CATEGORIES[ci]);
  shuffle(catOrder, rng);
  for (let id = 1; id <= n; id++) categories[id] = catOrder[id - 1];

  const posts = new Array(n + 1);
  let hotCount = 0;
  for (let id = 1; id <= n; id++) {
    const category = categories[id];
    // time：分层抖动，每层 1ms 以上 → 毫秒严格唯一
    const bucketStart = TIME_START + Math.floor(((id - 1) * span) / n);
    const bucketEnd = TIME_START + Math.floor((id * span) / n);
    const timeMs = bucketStart + Math.floor(rng() * Math.max(1, bucketEnd - bucketStart));
    // lastReplyTime ≥ time：普通帖 0..30 天增量，并列夹具统一固定
    let lastReplyMs;
    if (tieSet.has(id)) {
      lastReplyMs = Date.parse(TIE_LAST_REPLY);
    } else {
      const maxDelta = Math.min(30 * 24 * 3600 * 1000, TIME_END - timeMs);
      lastReplyMs = timeMs + Math.floor(rng() * Math.max(1, maxDelta));
    }
    const board = pickWeighted(rng);
    const tags = [category, SECOND_TAG[category][id % SECOND_TAG[category].length]];
    // repliesCount：2% 热帖 50..500，其余 0..30 低峰长尾
    let repliesCount;
    if (tieSet.has(id)) {
      repliesCount = TIE_REPLIES;
    } else if (rng() < HOT_SHARE) {
      repliesCount = rngInt(rng, HOT_REPLIES_MIN, HOT_REPLIES_MAX);
      hotCount++;
    } else {
      repliesCount = Math.floor(rng() * rng() * 31);
    }
    const views = Math.floor(Math.pow(rng(), 1.6) * 20000);
    const authorId = rngInt(rng, 1, users.length);
    const author = users[authorId - 1];
    posts[id] = {
      id,
      legacyId: "p" + pad(id, 14),
      authorId,
      authorName: author.name,
      board,
      category,
      title: "实验帖 " + pad(id, 6),
      excerpt:
        `${category}方向第 ${id} 号实验帖，主题「${board}」，标签 ${tags.join(" / ")}。` +
        "用于 LEMO backend-lab 的列表/排序/游标基准数据。",
      status: statuses[id],
      isAd: false,
      pinned: pinnedIds.has(id),
      essence: id % 97 === 0,
      likes: 0, // ④ 点赞行生成后回填
      repliesCount,
      views,
      time: iso(timeMs),
      lastReplyTime: iso(lastReplyMs),
      tags,
      _timeMs: timeMs,
      _lastReplyMs: lastReplyMs,
    };
  }
  return { posts, tieIds, pinnedIds, hotCount, statusCounts: { publishedN, removedN, draftN, pendingN } };
}

function buildLikes(opts, posts, tieIds, rng) {
  const n = opts.posts;
  const usersCount = opts.users;
  const tieSet = new Set(tieIds);
  const published = [];
  for (let id = 1; id <= n; id++) if (posts[id].status === "published") published.push(id);
  if (published.length === 0) throw new Error("没有 published 帖，无法生成点赞");
  const publishedNonTie = published.filter((id) => !tieSet.has(id));
  // 热门加权池：每 40 条 published 取一条，让点赞分布有长尾（仍严格确定性）
  const popular = publishedNonTie.filter((_, i) => i % 40 === 0);
  const tieRows = tieIds.length * TIE_LIKES;
  const restRows = opts.likes - tieRows;
  if (restRows < 0) {
    throw new Error(`--likes 至少需要 ${tieRows}（并列夹具各 ${TIE_LIKES} 条）`);
  }
  const maxRows = publishedNonTie.length * usersCount + tieRows;
  if (opts.likes > maxRows) {
    throw new Error(
      `--likes=${opts.likes} 超出可生成上限 ${maxRows}（(published-${tieIds.length})×users + ${tieRows}）`
    );
  }

  const usedByPost = new Map(); // postId -> Set(userId)
  const used = (pid) => {
    let s = usedByPost.get(pid);
    if (!s) {
      s = new Set();
      usedByPost.set(pid, s);
    }
    return s;
  };
  const rows = [];
  const pushRow = (pid, timeMs) => {
    const post = posts[pid];
    const set = used(pid);
    let userId = rngInt(rng, 1, usersCount);
    if (set.size < usersCount) {
      while (set.has(userId)) userId = userId % usersCount + 1;
    } else {
      throw new Error(`帖 ${pid} 可点赞用户已用尽，请增大 --users`);
    }
    set.add(userId);
    const t = timeMs ?? post._timeMs + Math.floor(rng() * (post._lastReplyMs - post._timeMs + 1));
    rows.push({ userId, postId: pid, timeMs: Math.min(Math.max(t, post._timeMs), post._lastReplyMs) });
  };

  // 并列夹具：每帖固定 TIE_LIKES 条，时间落在 [time,lastReplyTime]
  for (const pid of tieIds) for (let k = 0; k < TIE_LIKES; k++) pushRow(pid);

  for (let i = 0; i < restRows; i++) {
    let pid;
    if (popular.length > 0 && rng() < 0.3) {
      pid = popular[Math.floor(rng() * popular.length)];
    } else {
      pid = publishedNonTie[Math.floor(rng() * publishedNonTie.length)];
    }
    pushRow(pid);
  }

  rows.sort((a, b) => a.postId - b.postId || a.userId - b.userId);

  // 回填 likes 计数（派生量，唯一真相 = 点赞行）
  const counts = new Map();
  for (const row of rows) {
    counts.set(row.postId, (counts.get(row.postId) ?? 0) + 1);
    posts[row.postId].likes = counts.get(row.postId);
  }
  for (let id = 1; id <= n; id++) posts[id].likes = counts.get(id) ?? 0;
  return rows;
}

/* ---------- 自检（写盘前，全量断言） ---------- */
function selfCheck(opts, users, posts, likes, tieIds) {
  const n = opts.posts;
  const fail = (msg) => {
    throw new Error("自检失败: " + msg);
  };
  // 用户
  const userKeys = new Set();
  for (const u of users) {
    if (u.pbId.length !== 15 || !/^[a-z0-9]+$/.test(u.pbId)) fail(`pbId 非法 ${u.pbId}`);
    if (u.handle.length !== 8) fail(`handle 非法 ${u.handle}`);
    if (userKeys.has(u.handle)) fail(`handle 重复 ${u.handle}`);
    userKeys.add(u.handle);
  }
  // 帖
  const times = new Set();
  let pinned = 0;
  const statusCounts = { published: 0, removed: 0, draft: 0, pending: 0 };
  const catCounts = { 机娘: 0, 机甲: 0, 其他: 0 };
  for (let id = 1; id <= n; id++) {
    const p = posts[id];
    if (p.id !== id) fail("posts 未按 id 升序");
    if (p.legacyId !== "p" + pad(id, 14)) fail(`legacyId 非法 ${p.legacyId}`);
    if (!Number.isFinite(Date.parse(p.time))) fail(`time 非法 ${p.time}`);
    if (p.time.length !== 24 || !p.time.endsWith("Z")) fail(`time 非 UTC ISO ${p.time}`);
    if (times.has(p.time)) fail(`time 毫秒重复 ${p.time}`);
    times.add(p.time);
    if (Date.parse(p.lastReplyTime) < Date.parse(p.time)) fail(`lastReplyTime < time (id=${id})`);
    if (p.authorId < 1 || p.authorId > users.length) fail(`authorId 越界 ${p.authorId}`);
    if (p.authorName !== users[p.authorId - 1].name) fail(`authorName 不一致 id=${id}`);
    if (p.tags[0] !== p.category) fail(`tags[0] != category id=${id}`);
    if (p.excerpt.length > 200) fail(`excerpt 超 200 字 id=${id}`);
    if (p.title.length > 120) fail(`title 超 120 字 id=${id}`);
    if (p.isAd !== false) fail(`isAd 必须 false id=${id}`);
    statusCounts[p.status]++;
    catCounts[p.category]++;
    if (p.pinned) pinned++;
  }
  if (pinned !== PINNED_TOTAL) fail(`pinned 应为 ${PINNED_TOTAL}，实际 ${pinned}`);
  if (statusCounts.published + statusCounts.removed + statusCounts.draft + statusCounts.pending !== n)
    fail("status 计数和 != posts");
  // 并列夹具：同一 lastReplyTime / repliesCount / likes
  if (tieIds.length !== TIE_TOTAL) fail("tie 夹具条数错误");
  const first = posts[tieIds[0]];
  for (const id of tieIds) {
    const p = posts[id];
    if (p.status !== "published") fail(`并列夹具必须 published id=${id}`);
    if (p.lastReplyTime !== first.lastReplyTime) fail(`并列夹具 lastReplyTime 不一致 id=${id}`);
    if (p.repliesCount !== first.repliesCount) fail(`并列夹具 repliesCount 不一致 id=${id}`);
    if (p.likes !== first.likes) fail(`并列夹具 likes 不一致 id=${id}`);
  }
  // 点赞
  if (likes.length !== opts.likes) fail(`likes 行数 ${likes.length} != ${opts.likes}`);
  const likeKeys = new Set();
  const perPost = new Map();
  for (const row of likes) {
    const p = posts[row.postId];
    if (!p) fail(`点赞指向不存在帖 ${row.postId}`);
    if (p.status !== "published") fail(`点赞落在非 published 帖 ${row.postId}`);
    const key = row.userId + ":" + row.postId;
    if (likeKeys.has(key)) fail(`(userId,postId) 重复 ${key}`);
    likeKeys.add(key);
    if (Date.parse(iso(row.timeMs)) < Date.parse(p.time)) fail(`like.time < post.time ${key}`);
    perPost.set(row.postId, (perPost.get(row.postId) ?? 0) + 1);
  }
  for (let id = 1; id <= n; id++) {
    if (posts[id].likes !== (perPost.get(id) ?? 0)) fail(`posts[${id}].likes 未回填一致`);
  }
  return { statusCounts, catCounts, perPost };
}

/* ---------- 输出：JSONL ---------- */
function postLine(p) {
  return JSON.stringify({
    id: p.id,
    legacyId: p.legacyId,
    authorId: p.authorId,
    authorName: p.authorName,
    board: p.board,
    category: p.category,
    title: p.title,
    excerpt: p.excerpt,
    status: p.status,
    isAd: p.isAd,
    pinned: p.pinned,
    essence: p.essence,
    likes: p.likes,
    repliesCount: p.repliesCount,
    views: p.views,
    time: p.time,
    lastReplyTime: p.lastReplyTime,
    tags: p.tags,
  });
}

/* ---------- 输出：mysql.sql ---------- */
const SQL_COLS = {
  lab_users: "id,handle,name",
  lab_posts:
    "id,legacy_id,author_id,author_name,board,category,title,excerpt,status," +
    "is_ad,pinned,essence,likes,replies_count,views,time,last_reply_time,created",
  lab_likes: "user_id,post_id,created",
};
function sqlBatchWriter(sink, table) {
  const head = `INSERT INTO ${table} (${SQL_COLS[table]}) VALUES\n`;
  let rows = [];
  let bytes = 0;
  return {
    async add(rowSql) {
      const rowBytes = Buffer.byteLength(rowSql, "utf8") + 2;
      if (rows.length > 0 && bytes + rowBytes > MAX_SQL_STMT_BYTES) await this.flush();
      rows.push(rowSql);
      bytes += rowBytes;
    },
    async flush() {
      if (rows.length === 0) return;
      await sink.raw(head + rows.join(",\n") + ";\n");
      rows = [];
      bytes = 0;
    },
  };
}

/* ---------- 主流程 ---------- */
async function main() {
  const t0 = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.out, { recursive: true });
  const rng = mulberry32(opts.seed);

  process.stdout.write(
    `▸ 生成中 seed=${opts.seed} users=${opts.users} posts=${opts.posts} likes=${opts.likes}\n` +
      `  out=${opts.out}\n`
  );

  const users = buildUsers(opts.users);
  const { posts, tieIds } = buildPosts(opts, users, rng);
  const likes = buildLikes(opts, posts, tieIds, rng);
  const checks = selfCheck(opts, users, posts, likes, tieIds);
  // 自检后清掉内部字段，避免误写
  for (const p of posts) {
    if (!p) continue;
    delete p._timeMs;
    delete p._lastReplyMs;
  }

  const files = {};
  // 1) users.jsonl
  {
    const sink = hashSink(path.join(opts.out, "users.jsonl"));
    for (const u of users) await sink.line(JSON.stringify(u));
    files["users.jsonl"] = await sink.end();
  }
  // 2) posts.jsonl（id 升序）
  {
    const sink = hashSink(path.join(opts.out, "posts.jsonl"));
    for (let id = 1; id <= opts.posts; id++) await sink.line(postLine(posts[id]));
    files["posts.jsonl"] = await sink.end();
  }
  // 3) likes.jsonl（postId,userId 升序）
  {
    const sink = hashSink(path.join(opts.out, "likes.jsonl"));
    for (const row of likes) {
      await sink.line(
        JSON.stringify({ userId: row.userId, postId: row.postId, time: iso(row.timeMs) })
      );
    }
    files["likes.jsonl"] = await sink.end();
  }
  // 4) tie-posts.jsonl（posts.jsonl 的 10 行子集，供游标并列测试）
  {
    const sink = hashSink(path.join(opts.out, "tie-posts.jsonl"));
    for (const id of tieIds) await sink.line(postLine(posts[id]));
    files["tie-posts.jsonl"] = await sink.end();
  }
  // 5) mysql.sql
  {
    const sink = hashSink(path.join(opts.out, "mysql.sql"));
    await sink.raw(
      "-- LEMO backend-lab 种子数据（fixtures/generate.mjs 确定性生成，勿手改）\n" +
        `-- seed=${opts.seed} users=${opts.users} posts=${opts.posts} likes=${opts.likes}\n` +
        "USE lemo_lab;\n" +
        "SET NAMES utf8mb4;\n" +
        "DELETE FROM lab_likes;\n" +
        "DELETE FROM lab_posts;\n" +
        "DELETE FROM lab_users;\n" +
        "START TRANSACTION;\n"
    );
    const userBatch = sqlBatchWriter(sink, "lab_users");
    for (const u of users) {
      await userBatch.add(`(${u.id},${sqlStr(u.handle)},${sqlStr(u.name)})`);
    }
    await userBatch.flush();

    const postBatch = sqlBatchWriter(sink, "lab_posts");
    for (let id = 1; id <= opts.posts; id++) {
      const p = posts[id];
      await postBatch.add(
        `(${p.id},${sqlStr(p.legacyId)},${p.authorId},${sqlStr(p.authorName)},` +
          `${sqlStr(p.board)},${sqlStr(p.category)},${sqlStr(p.title)},${sqlStr(p.excerpt)},` +
          `${sqlStr(p.status)},${p.isAd ? 1 : 0},${p.pinned ? 1 : 0},${p.essence ? 1 : 0},` +
          `${p.likes},${p.repliesCount},${p.views},${sqlStr(mysqlDate(p.time))},` +
          `${sqlStr(mysqlDate(p.lastReplyTime))},${sqlStr(mysqlDate(p.time))})`
      );
    }
    await postBatch.flush();

    const likeBatch = sqlBatchWriter(sink, "lab_likes");
    for (const row of likes) {
      const created = mysqlDate(iso(row.timeMs));
      await likeBatch.add(`(${row.userId},${row.postId},${sqlStr(created)})`);
    }
    await likeBatch.flush();

    await sink.raw("COMMIT;\n");
    files["mysql.sql"] = await sink.end();
  }

  files["mysql.sql"].rows = users.length + opts.posts + likes.length; // INSERT 数据行数

  // 6) meta.json（确定性：无时间戳；sha256 自证）
  const likeStats = { min: Infinity, max: 0, sum: 0, zeroPosts: 0, publishedZeroPosts: 0 };
  let publishedCount = 0;
  let pinnedCount = 0;
  let hotReplies = 0;
  const boardCounts = Object.fromEntries(BOARDS.map((b) => [b, 0]));
  for (let id = 1; id <= opts.posts; id++) {
    const p = posts[id];
    likeStats.min = Math.min(likeStats.min, p.likes);
    likeStats.max = Math.max(likeStats.max, p.likes);
    likeStats.sum += p.likes;
    boardCounts[p.board]++;
    if (p.status === "published") {
      publishedCount++;
      if (p.likes === 0) likeStats.publishedZeroPosts++;
    }
    if (p.likes === 0) likeStats.zeroPosts++;
    if (p.pinned) pinnedCount++;
    if (p.repliesCount >= HOT_REPLIES_MIN) hotReplies++;
  }
  const tieFirst = posts[tieIds[0]];
  const meta = {
    generator: "fixtures/generate.mjs",
    deterministic: true,
    prng: "mulberry32",
    seed: opts.seed,
    scale: { users: opts.users, posts: opts.posts, likes: opts.likes },
    counts: {
      users: users.length,
      posts: opts.posts,
      published: publishedCount,
      likes: likes.length,
      pinned: pinnedCount,
      tiePosts: tieIds.length,
      hotPosts: hotReplies,
    },
    distribution: {
      status: checks.statusCounts,
      category: checks.catCounts,
      board: boardCounts,
      pinnedShare: pinnedCount / opts.posts,
      hotShare: hotReplies / opts.posts,
      likesPerPost: {
        min: likeStats.min,
        max: likeStats.max,
        avg: Number((likeStats.sum / opts.posts).toFixed(4)),
        zeroPosts: likeStats.zeroPosts,
        publishedZeroPosts: likeStats.publishedZeroPosts,
      },
    },
    timeRange: { start: iso(TIME_START), end: iso(TIME_END), uniqueMs: true },
    tieFixture: {
      ids: tieIds,
      lastReplyTime: tieFirst.lastReplyTime,
      repliesCount: tieFirst.repliesCount,
      likes: tieFirst.likes,
      note: "这 10 行同时存在于 posts.jsonl，tie-posts.jsonl 是其子集视图（装载不产生计数差）",
    },
    pbTimestamp: "2026-11-24 00:00:00.000Z",
    files: Object.fromEntries(
      Object.entries(files).map(([name, s]) => [
        name,
        { rows: s.rows ?? s.lines, bytes: s.bytes, sha256: s.sha256 },
      ])
    ),
  };
  writeFileSync(path.join(opts.out, "meta.json"), JSON.stringify(meta, null, 2) + "\n", "utf8");

  const elapsedMs = Date.now() - t0;
  const fmt = (b) => (b >= 1048576 ? (b / 1048576).toFixed(2) + " MiB" : (b / 1024).toFixed(1) + " KiB");
  process.stdout.write("✓ 生成完成\n");
  for (const [name, s] of Object.entries(files)) {
    process.stdout.write(
      `  ${name.padEnd(16)} rows=${String(s.rows ?? s.lines).padStart(7)}  ${fmt(s.bytes).padStart(10)}  sha256=${s.sha256}\n`
    );
  }
  process.stdout.write(
    `  meta.json        status=${JSON.stringify(checks.statusCounts)} pinned=${pinnedCount} hot=${hotReplies}\n`
  );
  process.stdout.write(`  耗时 ${elapsedMs} ms（不写入文件，保证可复现）\n`);
}

main().catch((err) => {
  console.error("✗ 生成失败:", err && err.stack ? err.stack : err);
  process.exit(1);
});
