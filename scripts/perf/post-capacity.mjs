// 始终新建临时 PB。不接受 URL、令牌、目录或已有数据库。用法见 docs/perf/database-capacity.md。
import { randomBytes } from "node:crypto";
import { startPocketBase } from "../../tests/pocketbase/instance.mjs";
import { pocketBasePostReader } from "../../src/lib/api/posts/postPage.ts";
import { FEED_POST_FIELDS, FORUM_POST_FIELDS } from "../../src/lib/forumProjection.ts";
import { feedCheck, load, lockMonitor, options, thresholds, verdict } from "./post-load.mjs";
import { checkPostParity } from "./post-parity.mjs";

const board = "容量演练";
const isPublic = row => row.status === "published" && !row.isAd;
const interactions = "user_interactions";
let stage = "options";

function response({ status, body }) {
  if (status !== 200) throw Object.assign(Error("请求失败"), { status });
  return body;
}

function list(client, page, perPage, params) {
  const query = new URLSearchParams({ ...params, page, perPage });
  return client.request("GET", "/api/collections/posts/records?" + query).then(response);
}

function reader(client) {
  return pocketBasePostReader({
    list: (page, size, params) => list(client, page, size, params),
    quote: JSON.stringify,
    fields: { plaza: FEED_POST_FIELDS, forum: FORUM_POST_FIELDS },
    feedFilters(keyword, category) {
      if (keyword || category) throw Error("演练不包含关键词或分类");
      return [];
    },
  });
}

async function seed({ api, superuser }, { posts, operations, parityOnly }) {
  const password = randomBytes(18).toString("hex");
  async function user(handle) {
    await superuser.create("users", { handle, name: handle, password, passwordConfirm: password });
    return api.signIn("users", handle, password);
  }
  const author = await user("load_author");
  const fans = [];
  if (!parityOnly) {
    for (let i = 0; i < operations / 5; i++) fans.push(await user("load_fan_" + i));
  }
  // 人为制造同时间、同热度、置顶和作者自己可读但不能出现在公开流的记录。
  const date = n => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
  for (let i = 0; i < posts; i++) {
    await superuser.create("posts", {
      legacyId: "capacity_" + i, board, title: "演练帖 " + i, kind: "text",
      authorId: author.user.id, authorName: author.user.name,
      time: date(i % 3), lastReplyTime: date(4 + i % 2),
      pinned: i % 23 === 0, essence: i % 7 === 0, repliesCount: i % 4, likes: i % 3,
      status: ["published", "draft", "pending", "removed"][i % 37] ?? "published",
      isAd: [4, 5].includes(i % 37), featured: i % 37 === 5,
    });
  }
  const rows = [];
  for (let page = 1; ; page++) {
    const result = await list(superuser, page, 200, { sort: "id", fields: FEED_POST_FIELDS });
    rows.push(...result.items);
    if (page >= result.totalPages) {
      if (result.totalItems !== rows.length) throw Error("快照不完整");
      break;
    }
  }
  const own = rows.filter(r => r.board === board);
  if (own.length !== posts || !own.some(r => r.isAd && !r.featured) || !own.some(r => r.isAd && r.featured) ||
      !own.some(r => r.pinned && isPublic(r)) ||
      !own.some(r => r.essence && isPublic(r)) || !own.some(r => r.status === "draft"))
    throw Error("夹具状态异常");
  return { author, fans, rows };
}

async function measure({ api, superuser }, { rows, fans }, config, locks) {
  const readPage = reader(api);
  const target = rows.find(row => row.legacyId === "capacity_0" && isPublic(row));
  const query = { channel: config.feed, keyword: "", category: "", perPage: 20 };
  if (config.feed === "forum") Object.assign(query, { board: "", essenceOnly: false, sort: "lastReply" });
  const expected = feedCheck(rows, query.perPage, config.feed);
  const pageCount = Math.min(5, expected.totalPages);
  async function read(index) {
    const page = index % pageCount + 1;
    return expected.matches(await readPage({ ...query, page }), page);
  }
  for (let index = 0; index < pageCount; index++) if (!await read(index)) throw Error("预热分页校验失败");
  const results = [];
  for (const concurrency of config.levels) {
    const rounds = [];
    for (let n = 0; n < 3; n++) {
      const saved = new Map();
      const startLocks = locks.count();
      const batch = { concurrency, operations: config.operations, read };
      const baseline = await load(batch);
      const mixed = await load({ ...batch, async write(i) {
        const fan = fans[i];
        const row = response(await fan.tryCreate(interactions, {
          ownerId: fan.user.id, postId: target.legacyId, kind: "like",
        }));
        if (!row?.id || row.ownerId !== fan.user.id || row.postId !== target.legacyId || row.kind !== "like") return false;
        saved.set(row.id, fan);
        return true;
      } });
      // 既查关系行也查帖子公开计数。清场使用原用户撤赞，下一轮必须从相同状态开始。
      const filter = `postId="${target.legacyId}" && kind="like"`;
      const persisted = await superuser.list(interactions, filter);
      const delta = (await api.get("posts", target.id)).likes - target.likes;
      const integrity = saved.size === (mixed.write?.count ?? 0) && saved.size === persisted.length &&
        persisted.every(r => saved.get(r.id)?.user.id === r.ownerId) && delta === saved.size;
      for (const [id, fan] of saved) await fan.remove(interactions, id);
      const reset = !(await superuser.list(interactions, filter)).length &&
        (await api.get("posts", target.id)).likes === target.likes;
      rounds.push({ baseline, mixed, persisted: persisted.length, delta, integrity: integrity && reset,
        lockSignals: locks.count() - startLocks });
      if (!integrity || !reset) break;
    }
    results.push(verdict(rounds, config.operations, concurrency));
    if (!rounds.at(-1).integrity) break;
  }
  return results;
}

async function run(config) {
  const cleanups = [];
  const locks = lockMonitor();
  let report;
  // 只继承启动本地二进制所需的系统环境，禁止宿主业务配置进入钩子。
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(path|systemroot|windir|temp|tmp|tmpdir|home|userprofile|lang)$/i.test(key)));
  try {
    stage = "setup";
    const pb = await startPocketBase({ after: fn => cleanups.push(fn), diagnostic() {} }, {},
      { baseEnv, onOutput: locks.capture });
    stage = "seed";
    const fixture = await seed(pb, config);
    stage = "parity";
    const parity = {
      guest: await checkPostParity(fixture.rows, reader(pb.api)),
      author: await checkPostParity(fixture.rows, reader(fixture.author)),
    };
    stage = "load";
    const levels = config.parityOnly ? [] : await measure(pb, fixture, config, locks);
    report = { version: 1, config, node: process.version, platform: process.platform, pocketbase: pb.version,
      parity, thresholds, levels };
  } finally {
    for (const cleanup of cleanups) await cleanup();
  }
  // 等 PB 退出且日志管道已关闭，末尾的锁告警也参与最终判定。
  const pass = !locks.count() && (config.parityOnly ||
    (report.levels.length === config.levels.length && report.levels.every(level => level.pass)));
  return { ...report, lockSignals: locks.count(), pass };
}

try {
  const report = await run(options(process.argv.slice(2)));
  console.log(JSON.stringify(report));
  process.exitCode = report.pass ? 0 : 1;
} catch (error) {
  // 不回显测试身份、响应体、环境、日志或路径。
  const detail = stage === "parity" && /^帖子分页对账失败（(载入快照|场景 \d+（\w+）第 \d+ 页)）$/.test(error?.message)
    ? error.message : undefined;
  console.log(JSON.stringify({ version: 1, pass: false, stage, detail }));
  process.exitCode = 2;
}
