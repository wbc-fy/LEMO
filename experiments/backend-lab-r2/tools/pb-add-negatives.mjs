/**
 * 给 PocketBase 实验库直插 5 条已发布广告负例（与 fixtures/negatives.sql 对齐）。
 * 必须在 PB 停止时运行；只用于可见性负例，不进入历史种子性能对照。
 *
 * 用法：docker compose stop pocketbase
 *   docker run --rm -v lemo-backend-lab-r2_pb_data:/pb/pb_data -v "$PWD/tools:/tools:ro" \
 *     node:22-alpine node --experimental-sqlite /tools/pb-add-negatives.mjs /pb/pb_data/data.db
 */
import { DatabaseSync } from "node:sqlite";

const dbPath = process.argv[2];
if (!dbPath) {
  console.error("用法: node tools/pb-add-negatives.mjs <data.db>");
  process.exit(2);
}
const db = new DatabaseSync(dbPath);
const rows = Array.from({ length: 5 }, (_, i) => {
  const n = i + 1;
  return {
    id: `p9000000000000${n}`,
    legacyId: `p9000000000000${n}`,
    authorId: "u00000000000001",
    authorName: "实验用户00001",
    board: "作品展示",
    title: `广告负例 ${n}`,
    excerpt: `visibility negative ad ${n}`,
    status: "published",
    isAd: 1,
    adLabel: "广告",
    pinned: 0,
    essence: 0,
    likes: 0,
    repliesCount: 0,
    views: 0,
    time: `2026-11-20T00:00:0${n}.000Z`,
    lastReplyTime: `2026-11-20T00:00:0${n}.000Z`,
    created: "2026-11-20 00:00:00.000Z",
    updated: "2026-11-20 00:00:00.000Z",
  };
});

const insert = db.prepare(`
  INSERT OR REPLACE INTO posts
  (id, created, updated, legacyId, board, kind, title, authorId, authorName, authorAvatar,
   time, lastReplyTime, likes, views, excerpt, covers, tags, comments, isAd, adLabel,
   linkedModelId, linkedSetIds, featured, repliesCount, pinned, essence, status, removedAt, modNote, photo)
  VALUES
  (:id, :created, :updated, :legacyId, :board, 'gallery', :title, :authorId, :authorName, NULL,
   :time, :lastReplyTime, :likes, :views, :excerpt, '[]', '["机甲"]', NULL, :isAd, :adLabel,
   '', NULL, 0, :repliesCount, :pinned, :essence, :status, '', '', '[]')
`);
db.exec("BEGIN");
try {
  for (const r of rows) insert.run(r);
  db.exec("COMMIT");
} catch (e) {
  db.exec("ROLLBACK");
  throw e;
}
const count = db.prepare("SELECT COUNT(*) c FROM posts WHERE id LIKE 'p9000000000000%'").get().c;
console.log(`[negatives] inserted=${rows.length} present=${count}`);
db.close();
