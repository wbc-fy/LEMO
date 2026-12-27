import { DatabaseSync } from "node:sqlite";

// 独立于线上查询构造器，避免两端共用错误的过滤或排序条件。时间沿用原始文本顺序。
const order = {
  lastReply: "lastReplyTime DESC",
  newest: "time DESC",
  hot: "repliesCount DESC, likes DESC",
};
const text = ["id", "legacyId", "title", "authorId", "board", "status", "time", "lastReplyTime"];
const counts = ["views", "repliesCount", "likes"];
const flags = ["pinned", "isAd", "essence"];
const fields = [...text, ...counts, ...flags];
const boardName = "容量演练";
const emptyBoard = "容量演练空板块";

function loadSnapshot(db, rows) {
  // legacyId 允许为空或重复，分页决胜始终使用真实主键。
  db.exec(`CREATE TABLE posts (
    id TEXT PRIMARY KEY, legacyId TEXT, title TEXT, authorId TEXT, board TEXT,
    status TEXT, time TEXT, lastReplyTime TEXT, views INTEGER, repliesCount INTEGER,
    likes INTEGER, pinned INTEGER, isAd INTEGER, essence INTEGER, featured INTEGER
  ) STRICT`);
  const insert = db.prepare(`INSERT INTO posts (${fields.join(",")},featured) VALUES (${fields.map(() => "?").join(",")},?)`);
  if (!Array.isArray(rows) || !rows.some(r => r.board === boardName && r.status === "published" && !r.isAd))
    throw new Error("缺少公开演练数据");
  for (const row of rows) {
    if (!row.id || !text.every(k => typeof row[k] === "string") || row.board === emptyBoard ||
        !["published", "removed", "draft", "pending"].includes(row.status) ||
        !counts.every(k => Number.isSafeInteger(row[k]) && row[k] >= 0) ||
        !flags.every(k => typeof row[k] === "boolean") || typeof row.featured !== "boolean") throw new Error("快照字段无效");
    insert.run(...text.map(k => row[k]), ...counts.map(k => row[k]), ...flags.map(k => Number(row[k])), Number(row.featured));
  }
}

function sqlPage(db, { channel, sort, board, essenceOnly, keyword, category, page, perPage }) {
  const plaza = channel === "plaza";
  if (keyword !== "" || category !== "" ||
      (!plaza && (channel !== "forum" || !Object.hasOwn(order, sort) || typeof board !== "string" || typeof essenceOnly !== "boolean")) ||
      !Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(perPage) || perPage < 1)
    throw new Error("不支持的对账查询");
  const where = plaza ? "FROM posts WHERE status = 'published' AND (isAd = 0 OR featured = 1)" :
    `FROM posts WHERE status = 'published' AND isAd = 0
    AND (? = '' OR board = ?) AND (? = 0 OR essence = 1)`;
  const args = plaza ? [] : [board === "全部" ? "" : board, board, Number(essenceOnly)];
  const sorting = plaza ? "time DESC" : `pinned DESC, ${order[sort]}`;
  const totalItems = db.prepare(`SELECT COUNT(*) AS n ${where}`).get(...args).n;
  const items = db.prepare(`SELECT * ${where} ORDER BY ${sorting}, id ASC LIMIT ? OFFSET ?`)
    .all(...args, perPage, (page - 1) * perPage);
  return { items, page, totalItems, totalPages: Math.ceil(totalItems / perPage) };
}

function samePage(expected, actual, plaza) {
  return actual?.page === expected.page && actual.totalItems === expected.totalItems &&
    actual.totalPages === expected.totalPages && Array.isArray(actual.items) &&
    actual.items.length === expected.items.length && expected.items.every((row, i) => {
      const item = actual.items[i];
      return text.every(k => item?.[k] === row[k]) && counts.every(k => item[k] === row[k]) &&
        flags.every(k => item[k] === Boolean(row[k])) && (!plaza || item.featured === Boolean(row.featured));
    });
}

/** 对同一静止快照逐页对账。以 SQL 页数为准，多查一页检测重复末页或越界泄漏。 */
export async function checkPostParity(rows, readPage) {
  const db = new DatabaseSync(":memory:");
  let pages = 0;
  let scenarios = 0;
  let stage = "载入快照";
  try {
    loadSnapshot(db, rows);
    const cases = [{ channel: "plaza" }];
    for (const sort of Object.keys(order)) {
      for (const [board, essenceOnly] of [["", false], [boardName, false], ["", true], [emptyBoard, false]])
        cases.push({ channel: "forum", sort, board, essenceOnly });
    }
    for (const scenario of cases) {
      scenarios++;
      for (let page = 1; ; page++) {
        stage = `场景 ${scenarios}（${scenario.sort ?? "plaza"}）第 ${page} 页`;
        const query = { ...scenario, keyword: "", category: "", page, perPage: 17 };
        const expected = sqlPage(db, query);
        if (!samePage(expected, await readPage(query), scenario.channel === "plaza")) throw new Error("分页内容不一致");
        pages++;
        if (page > expected.totalPages) break;
      }
    }
    return { pages, scenarios, rows: rows.length };
  } catch {
    // 不向报告传递驱动错误、请求地址或帖子内容。
    throw new Error(`帖子分页对账失败（${stage}）`);
  } finally {
    db.close();
  }
}
